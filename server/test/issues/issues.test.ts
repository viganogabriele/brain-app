import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  IssueConvertToTaskResultSchema,
  ProjectIssueSchema,
  type ServerEvent,
} from "@brain/shared";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { EventHub } from "../../src/events/hub.ts";
import { readLog } from "../../src/git/log.ts";
import { GitQueue } from "../../src/git/queue.ts";
import { git } from "../../src/git/run.ts";
import { registerIssueRoutes } from "../../src/http/routes/issues.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { watchVault } from "../../src/index/watcher.ts";
import { createIssuesService } from "../../src/issues/service.ts";
import { openTaskStore, type TaskStore } from "../../src/tasks/store.ts";

const directories: string[] = [];
const stores: TaskStore[] = [];
const indexes: VaultIndex[] = [];

afterEach(async () => {
  for (const index of indexes.splice(0)) index.close();

  for (const store of stores.splice(0)) store.close();

  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function setupVault() {
  const root = await mkdtemp(join(tmpdir(), "brain-issues-"));
  directories.push(root);

  await mkdir(join(root, ".brain"), { recursive: true });
  await mkdir(join(root, "work"), { recursive: true });

  await writeFile(
    join(root, ".brain", "schema.json"),
    JSON.stringify(
      {
        collections: {
          work: {
            label: "Work",
            issues: true,
            fields: {
              title: { required: true },
              status: { type: "enum", values: ["active", "paused"] },
            },
          },
        },
        private: ["work/secret-app.md"],
      },
      null,
      2,
    ),
  );

  await writeFile(
    join(root, "work", "alpha.md"),
    "---\ntitle: Alpha App\nstatus: active\n---\n\nMain workspace app.\n",
  );

  await writeFile(
    join(root, "work", "secret-app.md"),
    "---\ntitle: Secret App\nstatus: active\nprivate: true\n---\n\nPrivate work item.\n",
  );

  await git(root, ["init", "-q"]);
  await git(root, ["config", "user.name", "Test User"]);
  await git(root, ["config", "user.email", "test@example.com"]);
  // A developer's own signing setup can take seconds per commit.
  await git(root, ["config", "commit.gpgsign", "false"]);
  await git(root, ["add", "."]);
  await git(root, ["commit", "-q", "-m", "initial"]);

  const index = await VaultIndex.open(root, { timezone: "UTC" });
  indexes.push(index);

  const queue = new GitQueue({
    root,
    author: { name: "Test User", email: "test@example.com" },
    remote: null,
  });

  const tasks = openTaskStore(":memory:");
  stores.push(tasks);

  const hub = new EventHub();
  const events: ServerEvent[] = [];
  hub.subscribe((event) => events.push(event));

  const fixedNow = new Date("2026-12-17T10:00:00.000Z");

  const service = createIssuesService({
    root,
    index,
    queue,
    tasks,
    now: () => fixedNow,
    changed: () => hub.publish({ type: "issues" }),
    tasksChanged: () => hub.publish({ type: "tasks" }),
  });

  const app = new Hono();
  registerIssueRoutes(app, service);

  return { root, index, queue, tasks, hub, events, service, app };
}

describe("tasks of private issues", () => {
  it("remembers them at startup and when the issue is deleted, but not while the schema is broken", async () => {
    const { root, index, tasks, service } = await setupVault();
    const base = { notes: "", due: null, priority: "normal", listId: null } as const;
    await mkdir(join(root, ".brain/issues/a"), { recursive: true });

    const convert = async (title: string, project: string) => {
      const { id } = tasks.create({ ...base, title });
      await writeFile(
        join(root, `.brain/issues/a/${title}.md`),
        `---\nid: ${title}\ntitle: ${title}\nproject: ${project}\ntaskId: ${id}\n---\n`,
      );
    };

    const marked = () =>
      tasks
        .list()
        .flatMap((task) => (task.private ? [task.title] : []))
        .toSorted();

    await convert("open", "work/alpha.md");
    await convert("secret", "work/secret-app.md");
    const schema = await readFile(join(root, ".brain/schema.json"), "utf8");
    await writeFile(join(root, ".brain/schema.json"), "{ broken");
    const locked = await VaultIndex.open(root, { timezone: "UTC" });
    indexes.push(locked);
    const queue = new GitQueue({ root, author: null, remote: null });
    await createIssuesService({ root, index: locked, queue, tasks }).rememberPrivateTasks();
    expect(marked()).toEqual([]);

    await writeFile(join(root, ".brain/schema.json"), schema);
    await index.reload();
    await service.rememberPrivateTasks();
    expect(marked()).toEqual(["secret"]);

    await convert("later", "work/secret-app.md");
    await git(root, ["add", "-A"]);
    await git(root, ["commit", "-q", "-m", "external: issue"]);
    const issue = (await service.list({ includePrivate: true })).find(({ id }) => id === "later");

    const removed = await service.remove(
      "later",
      { baseHash: issue?.hash ?? "" },
      { includePrivate: true },
    );

    expect(removed.ok).toBe(true);
    expect(marked()).toEqual(["later", "secret"]);
  });
});

describe("internal issue service and HTTP routes", () => {
  it("creates, updates, archives, unarchives and deletes issues as git-committed markdown files", async () => {
    const { root, app, events } = await setupVault();

    const createdRes = await app.request("/api/issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectPath: "work/alpha.md",
        title: "Add keyboard shortcuts",
        description: "Let users trigger capture with a single key.",
        type: "improvement",
        priority: "high",
      }),
    });

    expect(createdRes.status).toBe(201);
    const created = ProjectIssueSchema.parse(await createdRes.json());
    expect(created).toMatchObject({
      projectPath: "work/alpha.md",
      projectSlug: "alpha",
      projectTitle: "Alpha App",
      title: "Add keyboard shortcuts",
      description: "Let users trigger capture with a single key.",
      type: "improvement",
      priority: "high",
      status: "todo",
      archived: false,
      archivedAt: null,
      taskId: null,
    });
    expect(created.path).toBe(".brain/issues/alpha/add-keyboard-shortcuts.md");

    const disk = await readFile(join(root, created.path), "utf8");
    expect(disk).toContain("project: work/alpha.md");
    expect(disk).toContain("type: improvement");
    expect(disk).toContain("priority: high");
    expect(disk).toContain("Let users trigger capture with a single key.");

    const log = await readLog(root, { limit: 5 });
    expect(log[0]?.subject).toBe(`app: create issue ${created.path}`);
    expect(events.some((entry) => entry.type === "issues")).toBe(true);

    // Reject stale baseHash with 409 Conflict.
    const conflictRes = await app.request(`/api/issues/${encodeURIComponent(created.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseHash: "stale-hash", status: "in-progress" }),
    });

    expect(conflictRes.status).toBe(409);

    // Update title, status and archive.
    const updatedRes = await app.request(`/api/issues/${encodeURIComponent(created.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseHash: created.hash,
        status: "in-progress",
        priority: "urgent",
      }),
    });

    expect(updatedRes.status).toBe(200);
    const updated = ProjectIssueSchema.parse(await updatedRes.json());
    expect(updated.status).toBe("in-progress");
    expect(updated.priority).toBe("urgent");
    expect(updated.hash).not.toBe(created.hash);

    const archivedRes = await app.request(`/api/issues/${encodeURIComponent(created.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseHash: updated.hash, archived: true }),
    });

    expect(archivedRes.status).toBe(200);
    const archived = ProjectIssueSchema.parse(await archivedRes.json());
    expect(archived.archived).toBe(true);
    expect(archived.archivedAt).toBe("2026-12-17T10:00:00.000Z");
    expect(archived.status).toBe("in-progress");

    const restoredRes = await app.request(`/api/issues/${encodeURIComponent(created.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseHash: archived.hash, archived: false }),
    });

    expect(restoredRes.status).toBe(200);
    const restored = ProjectIssueSchema.parse(await restoredRes.json());
    expect(restored.archived).toBe(false);
    expect(restored.archivedAt).toBeNull();
    expect(restored.status).toBe("in-progress");

    // Delete issue and confirm file removal.
    const deleteRes = await app.request(`/api/issues/${encodeURIComponent(created.id)}/remove`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseHash: restored.hash }),
    });

    expect(deleteRes.status).toBe(200);

    const afterList = ProjectIssueSchema.array().parse(
      await (await app.request("/api/issues")).json(),
    );

    expect(afterList).toEqual([]);
  });

  it("reads markdown issues written directly by an AI agent in .brain/issues", async () => {
    const { root, app } = await setupVault();

    await mkdir(join(root, ".brain", "issues", "alpha"), { recursive: true });
    await writeFile(
      join(root, ".brain", "issues", "alpha", "agent-note.md"),
      "---\ntitle: Cache search results\ntype: proposal\npriority: normal\nstatus: evaluating\n---\n\nSuggested while reviewing search latency.\n",
    );

    const listRes = await app.request("/api/issues?project=work%2Falpha.md");
    expect(listRes.status).toBe(200);
    const list = ProjectIssueSchema.array().parse(await listRes.json());
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: "alpha__agent-note",
      projectPath: "work/alpha.md",
      projectTitle: "Alpha App",
      title: "Cache search results",
      description: "Suggested while reviewing search latency.",
      type: "proposal",
      status: "evaluating",
      archived: false,
    });
  });

  it("converts an evaluating issue into a task, linking taskId and promoting status to todo", async () => {
    const { app, tasks, events } = await setupVault();
    const list = tasks.saveList("Engineering");

    if (!list || list === "duplicate") throw new Error("Could not create list");

    const created = ProjectIssueSchema.parse(
      await (
        await app.request("/api/issues", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectPath: "work/alpha.md",
            title: "Explore offline queue",
            description: "Queue mutations while disconnected.",
            type: "idea",
            priority: "urgent",
          }),
        })
      ).json(),
    );

    expect(created.status).toBe("evaluating");
    events.length = 0;

    const convertRes = await app.request(
      `/api/issues/${encodeURIComponent(created.id)}/convert-to-task`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseHash: created.hash,
          due: "2026-12-24",
          listId: list.id,
        }),
      },
    );

    expect(convertRes.status).toBe(201);
    const converted = IssueConvertToTaskResultSchema.parse(await convertRes.json());
    expect(converted.task).toMatchObject({
      title: "Explore offline queue",
      priority: "high",
      due: "2026-12-24",
      listId: list.id,
      done: false,
    });
    expect(converted.task.notes).toContain("[[alpha]]");
    expect(converted.task.notes).toContain("Queue mutations while disconnected.");
    expect(converted.issue.taskId).toBe(converted.task.id);
    expect(converted.issue.status).toBe("todo");
    expect(tasks.list().map((entry) => entry.id)).toContain(converted.task.id);
    expect(events.map((entry) => entry.type)).toContain("tasks");
    expect(events.map((entry) => entry.type)).toContain("issues");
  });

  it("enforces privacy for private items and [private] lines", async () => {
    const { app } = await setupVault();

    // Private target item cannot be accessed when private mode is off.
    const hiddenCreate = await app.request("/api/issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectPath: "work/secret-app.md",
        title: "Secret roadmap item",
        type: "feature",
      }),
    });

    expect(hiddenCreate.status).toBe(404);

    // Allowed when private=1 is enabled.
    const privateCreate = await app.request("/api/issues?private=1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectPath: "work/secret-app.md",
        title: "Secret roadmap item",
        type: "feature",
      }),
    });

    expect(privateCreate.status).toBe(201);

    // Public issue with a [private] line in description.
    const publicIssue = ProjectIssueSchema.parse(
      await (
        await app.request("/api/issues", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectPath: "work/alpha.md",
            title: "Public with secret note",
            description: "Visible line\nSecret token [private]\nAnother visible line",
            type: "bug",
          }),
        })
      ).json(),
    );

    expect(publicIssue.description).not.toContain("Secret token");
    expect(publicIssue.description).toContain("Visible line");

    // Refuses editing hidden private lines when private mode is off.
    const blockedEdit = await app.request(`/api/issues/${encodeURIComponent(publicIssue.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseHash: publicIssue.hash, title: "Overwrite" }),
    });

    expect(blockedEdit.status).toBe(422);

    // Public list hides the secret-app issue; private=1 shows both.
    const publicList = ProjectIssueSchema.array().parse(
      await (await app.request("/api/issues")).json(),
    );

    expect(publicList.map((entry) => entry.title)).toEqual(["Public with secret note"]);

    const privateList = ProjectIssueSchema.array().parse(
      await (await app.request("/api/issues?private=1")).json(),
    );

    expect(privateList).toHaveLength(2);
    expect(privateList.find((entry) => entry.id === publicIssue.id)?.description).toContain(
      "Secret token [private]",
    );
  });

  it("marks a task made from a private or partly hidden issue as private", async () => {
    const { root, service, tasks } = await setupVault();
    const everything = { includePrivate: true };

    const convert = async (projectPath: string, title: string, description: string) => {
      const created = await service.create(
        { projectPath, title, description, type: "bug", priority: "normal" },
        everything,
      );

      if (!created.ok) throw new Error(created.message);
      const { id, hash, path } = created.data;
      const converted = await service.convertToTask(id, { baseHash: hash }, everything);

      if (!converted.ok) throw new Error(converted.message);

      return { task: tasks.list().find((task) => task.id === converted.data.task.id), path };
    };

    const secret = await convert("work/secret-app.md", "Roadmap", "Sell it.");
    expect(secret.task?.private).toBe(true);
    expect(await readFile(join(root, secret.path), "utf8")).toContain("private: true");

    expect((await convert("work/alpha.md", "Lines", "Code 1 [private]")).task?.private).toBe(true);
    expect((await convert("work/alpha.md", "Links", "[[secret-app]]")).task?.private).toBe(true);
    const plain = await convert("work/alpha.md", "Plain", "See [[missing]].");
    expect(plain.task?.private).toBe(false);
    expect(await readFile(join(root, plain.path), "utf8")).not.toContain("private: true");

    // Editing the task does not make it public.
    tasks.update(secret.task?.id ?? "", { version: 1, done: true });
    expect(tasks.list().find((task) => task.id === secret.task?.id)).toMatchObject({
      done: true,
      private: true,
    });
  });

  it("refuses to write over hidden links or titles, or to convert them, with Show private off", async () => {
    const { root, service } = await setupVault();
    await mkdir(join(root, ".brain/issues/alpha"), { recursive: true });

    const write = (name: string, title: string, body: string) =>
      writeFile(
        join(root, `.brain/issues/alpha/${name}.md`),
        `---\nid: ${name}\nproject: work/alpha.md\ntitle: ${title}\n---\n\n${body}\n`,
      );

    await write("link", "Link", "Part of [[secret-app]].");
    await write("marked", "Layoffs # [private]", "Soon.");

    const issues = await service.list({ includePrivate: false });
    expect(JSON.stringify(issues)).not.toMatch(/secret-app|layoffs/i);

    for (const { id, hash } of issues) {
      const off = { includePrivate: false };
      expect(await service.update(id, { baseHash: hash, title: "New" }, off)).toMatchObject({
        status: 422,
      });
      expect(await service.convertToTask(id, { baseHash: hash }, off)).toMatchObject({
        status: 422,
      });
    }

    // The mark is a comment and gets lost when the owner edits: the issue must stay hidden.
    const marked = issues.find((issue) => issue.id === "marked");
    await service.update(
      "marked",
      { baseHash: marked?.hash ?? "", status: "done" },
      { includePrivate: true },
    );
    expect((await service.list({ includePrivate: false })).map((issue) => issue.id)).toEqual([
      "link",
    ]);
  });

  it("notifies the watcher when an external file is written under .brain/issues", async () => {
    const { root, index } = await setupVault();
    let resolveNotified: (() => void) | undefined;

    const notified = new Promise<boolean>((resolve) => {
      resolveNotified = () => resolve(true);
    });

    const watcher = watchVault(index, {
      debounceMs: 20,
      onIssues: () => {
        resolveNotified?.();
      },
    });

    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      await mkdir(join(root, ".brain", "issues", "alpha"), { recursive: true });
      await writeFile(
        join(root, ".brain", "issues", "alpha", "watched.md"),
        "---\ntitle: Watched issue\ntype: idea\n---\n",
      );

      const result = await Promise.race([
        notified,
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000)),
      ]);

      expect(result).toBe(true);
    } finally {
      await watcher.close();
    }
  });
});
