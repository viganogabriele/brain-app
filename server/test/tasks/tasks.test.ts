import Database from "better-sqlite3";
import { z } from "zod";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, expect, it } from "vite-plus/test";
import { AppTaskSchema, TaskInputSchema, type ServerEvent, type TaskInput } from "@brain/shared";
import { openTaskStore, type TaskStore } from "../../src/tasks/store.ts";
import { openPreferences } from "../../src/preferences.ts";
import { registerTaskRoutes } from "../../src/http/routes/tasks.ts";
import { EventHub } from "../../src/events/hub.ts";

const opened: TaskStore[] = [];
const directories: string[] = [];

afterEach(async () => {
  for (const store of opened.splice(0)) store.close();

  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

function memoryStore() {
  const store = openTaskStore(":memory:");
  opened.push(store);

  return store;
}

it("persists tasks across restarts in app.db alongside preferences", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brain-native-tasks-"));
  directories.push(directory);
  const file = join(directory, "app.db");
  const preferences = openPreferences(file);
  preferences.setPreference("existing", z.boolean(), true);
  const store = openTaskStore(file);

  const task = store.create(
    TaskInputSchema.parse({
      title: "Call the organiser",
      notes: "Ask about access",
      attachments: ["documents/pc/uptime-kuma.md"],
      due: "2026-11-01",
      priority: "high",
    }),
  );

  store.close();
  const reopened = openTaskStore(file);
  opened.push(reopened);
  expect(reopened.list()).toEqual([task]);
  reopened.update(task.id, { version: task.version, done: true, attachments: undefined });
  expect(reopened.list()[0]?.attachments).toEqual(task.attachments);
  reopened.update(task.id, {
    version: task.version + 1,
    attachments: ["documents/pc/uptime-kuma.md", "documents/pc/uptime-kuma.md"],
  });
  expect(reopened.list()[0]?.attachments).toEqual(["documents/pc/uptime-kuma.md"]);
  reopened.update(task.id, { version: task.version + 2, attachments: [] });
  expect(reopened.list()[0]?.attachments).toEqual([]);
  const plain = reopened.create(TaskInputSchema.parse({ title: "No attachments" }));
  expect(plain.attachments).toEqual([]);
  expect(reopened.list().find((entry) => entry.id === plain.id)).toEqual(plain);
  expect(preferences.getPreference("existing", z.boolean())).toBe(true);
  preferences.close();
});

it("rejects absolute, empty-segment, and traversal attachment paths", () => {
  for (const bad of [
    "/etc/passwd.md",
    "../secret.md",
    "documents/../secret.md",
    "documents//guide.md",
    "documents/./guide.md",
    "documents/pc/guide.txt",
  ]) {
    expect(TaskInputSchema.safeParse({ title: "Task", attachments: [bad] }).success).toBe(false);
  }

  expect(
    TaskInputSchema.safeParse({ title: "Task", attachments: ["documents/pc/uptime-kuma.md"] })
      .success,
  ).toBe(true);
});

it("imports each legacy item once and keeps native changes after a subsequent import", () => {
  const store = memoryStore();

  const legacy = [
    {
      path: "actions/call.md",
      title: "Call",
      fields: { checked: false, deadline: "2026-11-02" },
      body: "# Call\n\nBring the notes.",
    },
  ];

  store.importLegacy(legacy, "checked", "deadline");
  const imported = store.list()[0];

  if (!imported) throw new Error("Missing imported task");
  expect(imported.notes).toBe("Bring the notes.");
  expect(imported.due).toBe("2026-11-02");
  store.update(imported.id, { version: 1, title: "Updated in app", done: true });
  store.importLegacy(legacy, "checked", "deadline");
  expect(store.list()).toHaveLength(1);
  expect(store.list()[0]).toMatchObject({
    title: "Updated in app",
    done: true,
    version: 2,
    sourcePath: "actions/call.md",
  });
});

it("creates, edits and completes tasks through the API; rejects stale or invalid writes", async () => {
  const store = memoryStore();
  const app = new Hono();
  const hub = new EventHub();
  const events: ServerEvent[] = [];
  hub.subscribe((event) => events.push(event));
  registerTaskRoutes(app, store, hub);

  const request = (
    path: string,
    data: { title?: string; due?: string; version?: number; done?: boolean },
  ) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

  expect((await request("/api/tasks", { title: "   " })).status).toBe(400);
  expect((await request("/api/tasks", { title: "Wrong date", due: "2026-02-30" })).status).toBe(
    400,
  );
  const created = await request("/api/tasks", { title: "Draft a reply" });
  expect(created.status).toBe(201);
  const task = AppTaskSchema.parse(await created.json());
  expect(task.sourcePath).toBeNull();

  const changed = await request(`/api/tasks/${task.id}`, {
    version: task.version,
    done: true,
    title: "Reply drafted",
  });

  expect(changed.status).toBe(200);
  expect(AppTaskSchema.parse(await changed.json())).toMatchObject({
    done: true,
    title: "Reply drafted",
    version: 2,
  });
  expect(
    (await request(`/api/tasks/${task.id}`, { version: 1, title: "Stale draft" })).status,
  ).toBe(409);
  expect((await request("/api/tasks/missing", { version: 1, done: true })).status).toBe(404);
  const listed = AppTaskSchema.array().parse(await (await app.request("/api/tasks")).json());
  expect(listed).toHaveLength(1);
  expect(listed[0]?.title).toBe("Reply drafted");
  expect(events).toEqual([{ type: "tasks" }, { type: "tasks" }]);
});

it("keeps unspecified fields when a patch only completes the task", async () => {
  const store = memoryStore();
  const app = new Hono();
  registerTaskRoutes(app, store, new EventHub());

  const post = (path: string, data: Partial<TaskInput> & { version?: number; done?: boolean }) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

  const task = AppTaskSchema.parse(
    await (
      await post("/api/tasks", {
        title: "Book the venue",
        notes: "Ask for the larger room",
        due: "2026-11-01",
        priority: "high",
      })
    ).json(),
  );

  const completed = await post(`/api/tasks/${task.id}`, { version: task.version, done: true });

  expect(AppTaskSchema.parse(await completed.json())).toMatchObject({
    done: true,
    notes: "Ask for the larger room",
    due: "2026-11-01",
    priority: "high",
  });
});

it("keeps task lists in SQLite, moves tasks safely and rejects stale writes after list deletion", () => {
  const store = memoryStore();
  const home = store.saveList("Casa");
  const work = store.saveList("Lavoro");

  if (!home || home === "duplicate" || !work || work === "duplicate")
    throw new Error("Missing task lists");

  const task = store.create(
    TaskInputSchema.parse({
      title: "Buy paint",
      listId: home.id,
      due: "2026-11-01",
      priority: "high",
    }),
  );

  expect(store.saveList("casa")).toBe("duplicate");
  expect(store.saveList("Home", home.id)).toMatchObject({ id: home.id, name: "Home" });
  expect(store.update(task.id, { version: 1, listId: work.id })).toMatchObject({
    listId: work.id,
    version: 2,
    priority: "high",
    due: "2026-11-01",
  });
  expect(store.removeList(work.id)).toBe(true);
  expect(store.list()[0]).toMatchObject({
    listId: null,
    version: 3,
    title: "Buy paint",
    due: "2026-11-01",
  });
  expect(store.update(task.id, { version: 2, title: "Stale" })).toBe("conflict");
  expect(store.remove(task.id, 2)).toBe(false);
  expect(store.remove(task.id, 3)).toBe(true);
  expect(store.list()).toEqual([]);
});

it("rejects a nonexistent task list through the API", async () => {
  const store = memoryStore();
  const app = new Hono();
  registerTaskRoutes(app, store, new EventHub());

  const response = await app.request("/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Task", listId: "missing" }),
  });

  expect(response.status).toBe(400);
  expect(store.list()).toEqual([]);
});

it("upgrades the pre-list task database without changing existing task data", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brain-task-upgrade-"));
  directories.push(directory);
  const file = join(directory, "app.db");
  const legacy = new Database(file);
  legacy.exec(`CREATE TABLE app_tasks (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', due TEXT,
    priority TEXT NOT NULL DEFAULT 'normal', done INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
    sourcePath TEXT UNIQUE
  )`);
  legacy
    .prepare(
      "INSERT INTO app_tasks (id,title,notes,due,priority,done,version,createdAt,updatedAt,sourcePath) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    .run(
      "existing-task",
      "Keep me",
      "Original notes",
      "2026-11-02",
      "high",
      1,
      7,
      "2026-10-20T12:00:00Z",
      "2026-10-20T13:00:00Z",
      null,
    );
  legacy.close();
  const store = openTaskStore(file);
  opened.push(store);
  expect(store.list()).toEqual([
    expect.objectContaining({
      id: "existing-task",
      title: "Keep me",
      notes: "Original notes",
      done: true,
      version: 7,
      due: "2026-11-02",
      priority: "high",
      listId: null,
    }),
  ]);
  expect(store.lists()).toEqual([]);
});

it("does not resurrect deleted imports after reopening the database", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brain-import-restart-"));
  directories.push(directory);
  const file = join(directory, "app.db");
  const first = openTaskStore(file);
  const items = [{ path: "tasks/old.md", title: "Imported", fields: { done: false }, body: "" }];
  first.importLegacy(items, "done", null);
  const task = first.list()[0];

  if (!task) throw new Error("Missing imported task");
  expect(first.remove(task.id, task.version)).toBe(true);
  first.close();
  const second = openTaskStore(file);
  opened.push(second);
  second.importLegacy(items, "done", null);
  expect(second.list()).toEqual([]);
});

it("marks existing task databases as already imported during migration", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brain-import-migration-"));
  directories.push(directory);
  const file = join(directory, "app.db");
  const old = new Database(file);
  old.exec(`CREATE TABLE app_tasks (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', due TEXT,
    priority TEXT NOT NULL DEFAULT 'normal', done INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
    sourcePath TEXT UNIQUE
  )`);
  old.close();
  const preferences = openPreferences(file);

  try {
    expect(preferences.getPreference("legacyTasksImported", z.boolean())).toBe(true);
  } finally {
    preferences.close();
  }
});
