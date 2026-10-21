import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, expect, it } from "vite-plus/test";
import { AppTaskSchema, TaskInputSchema, type ServerEvent, type TaskInput } from "@brain/shared";
import { openTaskStore, type TaskStore } from "../../src/tasks/store.ts";
import { openStore } from "../../src/chat/store.ts";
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

it("persists tasks across restarts in app.db alongside chat data", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brain-native-tasks-"));
  directories.push(directory);
  const file = join(directory, "app.db");
  const chat = openStore(file);
  chat.createThread({
    id: "existing",
    title: "Existing chat",
    model: "default",
    pinnedProvider: null,
    pinnedUntil: null,
    createdAt: "2026-10-21T10:00:00Z",
    updatedAt: "2026-10-21T10:00:00Z",
  });
  const store = openTaskStore(file);

  const task = store.create(
    TaskInputSchema.parse({
      title: "Call the organiser",
      notes: "Ask about access",
      due: "2026-11-01",
      priority: "high",
    }),
  );

  store.close();
  const reopened = openTaskStore(file);
  opened.push(reopened);
  expect(reopened.list()).toEqual([task]);
  expect(chat.getThread("existing")?.title).toBe("Existing chat");
  chat.close();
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
