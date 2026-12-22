import Database from "better-sqlite3";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { Hono } from "hono";
import { z } from "zod";
import {
  AppTaskSchema,
  GuestTaskSchema,
  TaskInputSchema,
  TaskShareResultSchema,
  type GuestChange,
  type ServerEvent,
  type TaskShareInput,
} from "@brain/shared";
import { EventHub } from "../../src/events/hub.ts";
import { registerTaskRoutes } from "../../src/http/routes/tasks.ts";
import { registerShareRoutes } from "../../src/http/share.ts";
import { openTaskStore } from "../../src/tasks/store.ts";
import { myPulls } from "../../src/github/activity.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

function setup(options: { trustProxy?: boolean } = {}) {
  const store = openTaskStore(":memory:");
  const hub = new EventHub();
  const app = new Hono();
  const events: ServerEvent[] = [];
  hub.subscribe((event) => events.push(event));
  registerShareRoutes(app, store, hub, options);
  registerTaskRoutes(app, store, hub);

  const post = (path: string, body: string, headers: Record<string, string> = {}) =>
    app.request(path, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json", ...headers },
    });

  return {
    store,
    events,
    share: async (id: string, input: TaskShareInput = {}) =>
      TaskShareResultSchema.parse(
        await (await post(`/api/tasks/${id}/share`, JSON.stringify(input))).json(),
      ),
    unshare: (id: string) => post(`/api/tasks/${id}/unshare`, "{}"),
    guest: (key: string, change?: GuestChange, address = "203.0.113.9") =>
      post("/share/task", JSON.stringify({ key, change }), { "X-Forwarded-For": address }),
    tasks: async () => AppTaskSchema.array().parse(await (await app.request("/api/tasks")).json()),
  };
}

const input = (title: string, notes = "") => TaskInputSchema.parse({ title, notes });

it("shares one task, keeps the same link, and brings the friend's answer back to the task", async () => {
  const { store, events, share, guest, tasks } = setup();

  try {
    const task = store.create(input("Book the hall", "Ask for a discount"));
    store.create(input("Something private"));

    const first = await share(task.id, { person: "Marco" });
    expect(first.task.share).toMatchObject({ person: "Marco", started: false, note: "" });

    const page = await guest(first.key);
    expect(page.headers.get("cache-control")).toBe("no-store");
    const seen = GuestTaskSchema.parse(await page.json());
    // Neither the owner's label nor the notes reach the guest unless they are shared on purpose.
    expect(seen).toMatchObject({ title: "Book the hall", notes: "", status: "Open", version: 1 });
    expect(JSON.stringify(seen)).not.toContain("Marco");

    const again = await share(task.id, { withNotes: true });
    expect(again).toMatchObject({ key: first.key, replaced: false });
    expect(again.task.share?.person).toBe("Marco");
    expect(await (await guest(first.key)).json()).toMatchObject({ notes: "Ask for a discount" });

    events.length = 0;
    const started = await guest(first.key, { status: "In progress", note: "On it", version: 1 });
    expect(started.status).toBe(200);
    expect(events).toEqual([{ type: "tasks" }]);

    const stale = await guest(first.key, { status: "Open", note: "", version: 1 });
    expect(stale.status).toBe(409);

    await guest(first.key, { status: "Done", note: "Booked!", version: 2 });

    const saved = (await tasks()).find((entry) => entry.id === task.id);
    expect(saved).toMatchObject({ done: true, share: { note: "Booked!", person: "Marco" } });
  } finally {
    store.close();
  }
});

it("refuses links that were stopped, expired, never existed or whose task is gone", async () => {
  const { store, share, unshare, guest } = setup();

  try {
    const task = store.create(input("Deliver"));
    const { key } = await share(task.id);

    expect((await guest("0".repeat(64))).status).toBe(404);
    expect((await guest("nonsense")).status).toBe(404);

    expect((await unshare(task.id)).status).toBe(200);
    expect((await guest(key)).status).toBe(404);

    const next = await share(task.id);
    expect(next.key).not.toBe(key);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now - 31 * 86_400_000);
    await share(task.id);
    vi.restoreAllMocks();
    expect((await guest(next.key)).status).toBe(404);
    // Copying the link again renews it: the one already sent works once more.
    expect((await share(task.id)).key).toBe(next.key);
    expect((await guest(next.key)).status).toBe(200);

    expect(store.remove(task.id, 1)).toBe(true);
    expect((await guest(next.key)).status).toBe(404);
  } finally {
    store.close();
  }
});

it("limits changes per link, so a guest cannot keep the owner from editing the task", async () => {
  const { store, share, guest } = setup({ trustProxy: true });

  try {
    const task = store.create(input("Deliver"));
    const { key } = await share(task.id);
    const other = await share(store.create(input("Another")).id);

    const change = (link: string, version: number) =>
      guest(link, { status: "Open", note: String(version), version }, `203.0.113.${version}`);

    for (let version = 1; version <= 10; version += 1)
      expect((await change(key, version)).status).toBe(200);
    expect((await change(key, 11)).status).toBe(429);

    // Reading still works, and so do other links.
    expect(GuestTaskSchema.parse(await (await guest(key)).json()).version).toBe(11);
    expect((await change(other.key, 1)).status).toBe(200);
  } finally {
    store.close();
  }
});

it("limits every shared-task request per address", async () => {
  const { store, guest } = setup({ trustProxy: true });
  const unknown = "0".repeat(64);

  try {
    for (let attempt = 0; attempt < 60; attempt += 1)
      expect((await guest(unknown)).status).toBe(404);
    expect((await guest(unknown)).status).toBe(429);
    expect((await guest(unknown, undefined, "198.51.100.7")).status).toBe(404);
  } finally {
    store.close();
  }
});

it("turns earlier shared tasks into tasks linked to their project, with their links working", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brain-shares-"));
  const file = join(directory, "app.db");
  openTaskStore(file).close();
  const db = new Database(file);
  const hash = "4bcd5f0f9b8d4b0b7a4b7ab2e1ac9f1c7d3e9a55c1b2c3d4e5f60718293a4b5c";

  db.exec(`DROP TABLE task_shares; DROP TABLE private_paths;
    ALTER TABLE app_tasks DROP COLUMN private; ALTER TABLE mcp_tokens DROP COLUMN read_only;
    PRAGMA user_version = 5;
    CREATE TABLE assignments(id TEXT PRIMARY KEY, project TEXT NOT NULL, person TEXT NOT NULL,
      title TEXT NOT NULL, status TEXT DEFAULT 'Open', note TEXT DEFAULT '', version INTEGER DEFAULT 1,
      updated INTEGER NOT NULL, secret TEXT UNIQUE, expires INTEGER)`);

  const insert = db.prepare("INSERT INTO assignments VALUES (?,?,?,?,?,?,?,?,?,?)");
  const later = Date.now() + 86_400_000;
  insert.run("a", "work/site.md", "Sam", "Write", "In progress", "Soon", 2, 1000, hash, later);
  insert.run("b", "work/site.md", "Ada", "Review", "Done", "", 1, 1000, null, null);
  db.close();

  const store = openTaskStore(file);

  try {
    const tasks = new Map(store.list().map((task) => [task.id, task]));
    expect(tasks.get("a")).toMatchObject({
      title: "Write",
      done: false,
      attachments: ["work/site.md"],
      share: { person: "Sam", started: true, note: "Soon" },
    });
    expect(tasks.get("b")).toMatchObject({ done: true, share: null });
    // Only the hash of an old link was kept, so copying it again makes a new one and says so.
    expect(store.share("a", {})).toMatchObject({ replaced: true });
    expect(store.share("a", {})).toMatchObject({ replaced: false });
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it("loads open authored pulls past the first page", async () => {
  const result = await myPulls("fake", async (address) => {
    const url = new URL(z.string().parse(address));

    if (url.pathname === "/user") return Response.json({ login: "reader" });
    expect(url.searchParams.get("q")).toBe("author:reader is:pr is:open");
    const first = url.searchParams.get("page") === "1";

    return Response.json({
      total_count: 101,
      items: Array.from({ length: first ? 100 : 1 }, (_, i) => ({
        number: i + 1,
        title: "Change",
        html_url: "https://github.com/org/" + (first ? "one" : "two") + "/pull/" + (i + 1),
      })),
    });
  });

  expect(result.pulls).toHaveLength(101);
});
