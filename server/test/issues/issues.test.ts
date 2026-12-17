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
