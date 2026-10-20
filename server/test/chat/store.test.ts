import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { Message, Run, Thread } from "@brain/shared";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { openStore } from "../../src/chat/store.ts";
import type { ChatStore } from "../../src/chat/store.ts";

let store: ChatStore;

beforeEach(() => {
  store = openStore(":memory:");
});

afterEach(() => {
  store.close();
});

function thread(id: string, updatedAt: string): Thread {
  return {
    id,
    title: `Thread ${id}`,
    model: "default",
    pinnedProvider: null,
    pinnedUntil: null,
    createdAt: "2026-10-20T10:00:00.000Z",
    updatedAt,
  };
}

function message(id: string, threadId: string, role: "user" | "assistant" = "user"): Message {
  return {
    id,
    threadId,
    role,
    text: `text of ${id}`,
    attachments: role === "user" ? ["notes/scratch.md"] : [],
    runId: null,
    tools: [],
    createdAt: "2026-10-20T10:00:00.000Z",
  };
}

function run(id: string, threadId: string, status: Run["status"] = "queued"): Run {
  return {
    id,
    threadId,
    messageId: `m-${id}`,
    status,
    provider: "claude",
    model: "sonnet",
    continues: null,
    fallbackReason: null,
    createdAt: "2026-10-20T10:00:00.000Z",
    startedAt: null,
    finishedAt: null,
    change: null,
    error: null,
  };
}

it("creates, reads, updates and orders threads", () => {
  store.createThread(thread("a", "2026-10-20T10:00:00.000Z"));
  store.createThread(thread("b", "2026-10-20T11:00:00.000Z"));
  store.createThread(thread("c", "2026-10-20T10:30:00.000Z"));
  expect(store.listThreads().map((entry) => entry.id)).toEqual(["b", "c", "a"]);
  expect(store.getThread("a")?.title).toBe("Thread a");
  expect(store.getThread("missing")).toBeNull();

  const updated = store.updateThread("a", {
    title: "Renamed",
    model: "deep",
    pinnedProvider: "codex",
    pinnedUntil: "2026-10-20T12:00:00.000Z",
    updatedAt: "2026-10-20T12:00:00.000Z",
  });

  expect(updated).toEqual({
    id: "a",
    title: "Renamed",
    model: "deep",
    pinnedProvider: "codex",
    pinnedUntil: "2026-10-20T12:00:00.000Z",
    createdAt: "2026-10-20T10:00:00.000Z",
    updatedAt: "2026-10-20T12:00:00.000Z",
  });

  expect(store.getThread("a")).toEqual(updated);
  expect(store.listThreads().map((entry) => entry.id)).toEqual(["a", "b", "c"]);
  expect(store.updateThread("missing", { title: "x" })).toBeNull();
});

it("keeps messages in insertion order with attachments and tools", () => {
  store.createThread(thread("a", "2026-10-20T10:00:00.000Z"));
  store.createThread(thread("b", "2026-10-20T10:00:00.000Z"));
  store.addMessage(message("m1", "a"));
  store.addMessage({
    ...message("m2", "a", "assistant"),
    runId: "r1",
    tools: [{ id: "t1", name: "Read", kind: "read", summary: "read notes/scratch.md" }],
  });

  store.addMessage(message("other", "b"));
  store.addMessage(message("m3", "a"));
  const messages = store.listMessages("a");
  expect(messages.map((entry) => entry.id)).toEqual(["m1", "m2", "m3"]);
  expect(messages[0]?.attachments).toEqual(["notes/scratch.md"]);
  expect(messages[1]?.tools[0]?.summary).toBe("read notes/scratch.md");
  expect(messages[1]?.runId).toBe("r1");
  expect(store.getMessage("m3")?.text).toBe("text of m3");
  expect(store.getMessage("nope")).toBeNull();
});

it("stores runs with their change summary and worktree", () => {
  store.createThread(thread("a", "2026-10-20T10:00:00.000Z"));
  store.createRun(run("r1", "a"), "/tmp/wt/r1");
  store.createRun(run("r2", "a", "needs_review"), null);
  store.createRun(run("r3", "a", "applied"), null);
  expect(store.worktreeOf("r1")).toBe("/tmp/wt/r1");
  expect(store.worktreeOf("r2")).toBeNull();
  expect(store.listRuns("a").map((entry) => entry.id)).toEqual(["r1", "r2", "r3"]);
  expect(store.runsWithStatus(["queued", "needs_review"]).map((entry) => entry.id)).toEqual([
    "r1",
    "r2",
  ]);

  expect(store.runsWithStatus([])).toEqual([]);

  const change = {
    files: [
      { path: "notes/a.md", status: "added" as const, oldPath: null, additions: 2, deletions: 0 },
    ],
    additions: 2,
    deletions: 0,
    newProblems: [],
    reviewReasons: ["review is required for every change"],
    commit: null,
    undoCommit: null,
  };

  const updated = store.updateRun("r1", {
    status: "needs_review",
    change,
    startedAt: "2026-10-20T10:01:00.000Z",
    fallbackReason: "Claude limit reached",
    provider: "codex",
  });

  expect(updated?.change).toEqual(change);
  expect(store.getRun("r1")).toEqual(updated);
  expect(store.worktreeOf("r1")).toBe("/tmp/wt/r1");
  store.setWorktree("r1", null);
  expect(store.worktreeOf("r1")).toBeNull();
  expect(store.getRun("missing")).toBeNull();
  expect(store.updateRun("missing", { status: "failed" })).toBeNull();
});

it("keeps one session per thread and provider", () => {
  store.createThread(thread("a", "2026-10-20T10:00:00.000Z"));
  expect(store.getSession("a", "claude")).toBeNull();
  store.setSession("a", "claude", "s1");
  store.setSession("a", "codex", "c1");
  store.setSession("a", "claude", "s2");
  expect(store.getSession("a", "claude")).toBe("s2");
  expect(store.getSession("a", "codex")).toBe("c1");
});

it("stores validated JSON preferences", () => {
  const Schema = z.object({ open: z.boolean() });
  expect(store.getPreference("panel", Schema)).toBeNull();
  store.setPreference("panel", Schema, { open: true });
  store.setPreference("panel", Schema, { open: false });
  expect(store.getPreference("panel", Schema)).toEqual({ open: false });
});

it("deletes nothing when a thread is unknown and rejects orphan rows", () => {
  expect(() => {
    store.addMessage(message("m1", "missing"));
  }).toThrow();
});

it("migrates a file database once and keeps its data across reopen", async () => {
  const dir = await mkdtemp(join(tmpdir(), "brain-store-"));

  try {
    const file = join(dir, "app.db");
    const first = openStore(file);
    first.createThread(thread("a", "2026-10-20T10:00:00.000Z"));
    first.addMessage(message("m1", "a"));
    first.close();

    const second = openStore(file);
    const third = openStore(file);
    expect(second.listThreads().map((entry) => entry.id)).toEqual(["a"]);
    expect(third.listMessages("a").map((entry) => entry.id)).toEqual(["m1"]);
    second.close();
    third.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
