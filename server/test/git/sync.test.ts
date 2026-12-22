import { access, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { SyncStatus } from "@brain/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { GitQueue } from "../../src/git/queue.ts";
import { startSyncLoop, syncTick } from "../../src/sync/loop.ts";
import { command, repos, save } from "./repos.ts";

let repo: Awaited<ReturnType<typeof repos>>;
let queue: GitQueue;

beforeEach(async () => {
  repo = await repos();
  queue = new GitQueue({ root: repo.root, author: null, remote: "origin" });
});

afterEach(async () => {
  vi.useRealTimers();
  await repo.cleanup();
});

it("pulls laptop edits, pushes app commits, and publishes status snapshots", async () => {
  const states: SyncStatus[] = [];
  const unsubscribe = queue.onStatus((status) => states.push(status));
  await save(repo.laptop, "laptop.md", "laptop\n");
  await command(repo.laptop, ["push"]);
  expect(await queue.pull()).toEqual({ ok: true });
  expect(await readFile(join(repo.root, "laptop.md"), "utf8")).toBe("laptop\n");
  expect(queue.status()).toMatchObject({ state: "idle", ahead: 0, remote: true });
  expect(Number.isFinite(Date.parse(queue.status().lastPullAt ?? ""))).toBe(true);
  await writeFile(join(repo.root, "entry.md"), "app\n");
  const commit = await queue.commitPaths(["entry.md"], "app: edit");
  expect(queue.status().ahead).toBe(1);
  expect(await queue.push()).toEqual({ ok: true });
  expect((await command(repo.remote, ["rev-parse", "main"])).trim()).toBe(commit);
  expect(queue.status()).toMatchObject({ state: "idle", ahead: 0 });
  expect(Number.isFinite(Date.parse(queue.status().lastPushAt ?? ""))).toBe(true);
  expect(states.some((status) => status.state === "syncing")).toBe(true);
  expect(states.at(-1)).toEqual(queue.status());
  expect(queue.get()).toEqual(queue.status());
  const snapshot = queue.status();
  snapshot.conflictFiles.push("fake.md");
  expect(queue.status().conflictFiles).toEqual([]);
  unsubscribe();
  const count = states.length;
  await queue.pull();
  expect(states).toHaveLength(count);
});

it("supports a remote URL without upstream configuration", async () => {
  await command(repo.root, ["branch", "--unset-upstream"]);
  queue = new GitQueue({ root: repo.root, author: null, remote: repo.remote });
  await save(repo.laptop, "laptop.md", "laptop\n");
  await command(repo.laptop, ["push"]);
  expect(await queue.pull()).toEqual({ ok: true });
  await writeFile(join(repo.root, "entry.md"), "app\n");
  await queue.commitPaths(["entry.md"], "app: edit via URL");
  expect(queue.status().ahead).toBe(1);
  expect(await queue.push()).toEqual({ ok: true });
  expect(queue.status().ahead).toBe(0);
});

it.each(["http", "git"])("says that a remote over %s is not allowed", async (scheme) => {
  await command(repo.root, ["remote", "set-url", "origin", `${scheme}://host.invalid/vault.git`]);
  expect(await queue.pull()).toEqual({ ok: false });
  expect(queue.status()).toMatchObject({
    state: "error",
    message: expect.stringContaining(`The vault's remote uses ${scheme}, which the app does not`),
  });
});

it("counts unpushed commits with a remote URL before the first pull", async () => {
  await command(repo.root, ["branch", "--unset-upstream"]);
  queue = new GitQueue({ root: repo.root, author: null, remote: repo.remote });
  await writeFile(join(repo.root, "entry.md"), "unpushed\n");
  await queue.commitPaths(["entry.md"], "app: before first pull");
  expect(queue.status().ahead).toBe(1);
});

it("aborts pull conflicts, blocks writes, and clears only after a later successful pull", async () => {
  await writeFile(join(repo.root, "entry.md"), "server\n");
  const before = await queue.commitPaths(["entry.md"], "app: server edit");
  const original = (await command(repo.root, ["rev-parse", "HEAD~1"])).trim();
  await save(repo.laptop, "entry.md", "laptop\n");
  await command(repo.laptop, ["push"]);
  expect(await queue.pull()).toEqual({ ok: false });
  expect(queue.status()).toMatchObject({
    state: "conflict",
    conflictFiles: ["entry.md"],
    ahead: 1,
  });
  expect(queue.blocked).toBe(true);
  expect((await command(repo.root, ["rev-parse", "HEAD"])).trim()).toBe(before);
  expect(await command(repo.root, ["status", "--porcelain=v1"])).toBe("");
  await expect(access(join(repo.root, ".git/rebase-merge"))).rejects.toThrow();
  await expect(access(join(repo.root, ".git/rebase-apply"))).rejects.toThrow();
  await expect(queue.commitPaths(["entry.md"], "app: blocked")).rejects.toMatchObject({
    status: 423,
  });
  await expect(queue.commitStray()).rejects.toMatchObject({ status: 423 });
  await expect(queue.revert(before ?? "")).rejects.toMatchObject({ status: 423 });
  await expect(queue.addWorktree(join(repo.dir, "blocked"), "agent/blocked")).rejects.toMatchObject(
    { status: 423 },
  );
  await expect(queue.fastForward("main")).rejects.toMatchObject({ status: 423 });
  await queue.push();
  expect(queue.blocked).toBe(true);
  expect(queue.status().state).toBe("conflict");
  // The laptop resolves by restoring the common base; neither side rewrites history.
  await command(repo.laptop, ["revert", "--no-edit", "HEAD"]);
  expect((await command(repo.laptop, ["show", `${original}:entry.md`])).trim()).toBe("base");
  await command(repo.laptop, ["push"]);
  const blockedDuringRecovery: boolean[] = [];

  const unsubscribe = queue.onStatus((status) => {
    if (status.state === "syncing") blockedDuringRecovery.push(queue.blocked);
  });

  expect(await queue.pull()).toEqual({ ok: true });
  unsubscribe();
  expect(blockedDuringRecovery.length).toBeGreaterThan(0);
  expect(blockedDuringRecovery.every(Boolean)).toBe(true);
  expect(queue.blocked).toBe(false);
  expect(queue.status()).toMatchObject({ state: "idle", conflictFiles: [], message: null });
  expect(await readFile(join(repo.root, "entry.md"), "utf8")).toBe("server\n");
});

it("pulls nothing and touches nothing when the remote has no new commits, even if dirty", async () => {
  await writeFile(join(repo.root, "entry.md"), "unsaved\n");
  expect(await queue.pull()).toEqual({ ok: true });
  expect(await readFile(join(repo.root, "entry.md"), "utf8")).toBe("unsaved\n");
});

it("preserves dirty files when pull fails and keeps the queue usable", async () => {
  await save(repo.laptop, "laptop.md", "laptop\n");
  await command(repo.laptop, ["push"]);
  await writeFile(join(repo.root, "entry.md"), "unsaved\n");
  expect(await queue.pull()).toEqual({ ok: false });
  expect(queue.blocked).toBe(false);
  expect(queue.status().state).toBe("error");
  expect(await readFile(join(repo.root, "entry.md"), "utf8")).toBe("unsaved\n");
  expect(await queue.run("read", async () => "works")).toBe("works");
});

it("clears a conflict once the user merges the remote by hand", async () => {
  await save(repo.laptop, "entry.md", "laptop\n");
  await command(repo.laptop, ["push"]);
  await writeFile(join(repo.root, "entry.md"), "server\n");
  await queue.commitStray();
  expect(await queue.pull()).toEqual({ ok: false });
  expect(queue.blocked).toBe(true);
  // The user resolves it in a terminal with a merge that keeps the server's line.
  await command(repo.root, ["pull", "--no-rebase", "--no-edit", "-X", "ours", "origin", "main"]);
  expect(await queue.pull()).toEqual({ ok: true });
  expect(queue.blocked).toBe(false);
  expect(queue.status()).toMatchObject({ state: "idle", conflictFiles: [] });
  expect(await readFile(join(repo.root, "entry.md"), "utf8")).toBe("server\n");
  expect(await queue.push()).toEqual({ ok: true });
});

it("reports an unreachable remote as an error without blocking writes", async () => {
  await rm(repo.remote, { recursive: true, force: true });
  expect(await queue.pull()).toEqual({ ok: false });
  expect(queue.blocked).toBe(false);
  expect(queue.status()).toMatchObject({ state: "error", conflictFiles: [] });
  expect(queue.status().message).toContain("does not appear to be a git repository");
  await writeFile(join(repo.root, "entry.md"), "offline\n");
  expect(await queue.commitPaths(["entry.md"], "app: offline edit")).toBeTruthy();
});

it("treats a remote without the branch as nothing to pull and pushes the first commits", async () => {
  const empty = join(repo.dir, "empty.git");
  await command(repo.dir, ["init", "--bare", "--initial-branch=main", empty]);
  await command(repo.root, ["remote", "add", "fresh", empty]);
  queue = new GitQueue({ root: repo.root, author: null, remote: "fresh" });
  expect(await queue.pull()).toEqual({ ok: true });
  expect(queue.blocked).toBe(false);
  await queue.commitStray();
  expect(queue.status().ahead).toBeGreaterThan(0);
  await syncTick(queue);
  expect(await command(empty, ["rev-parse", "main"])).toBe(
    await command(repo.root, ["rev-parse", "HEAD"]),
  );
  expect(queue.status()).toMatchObject({ state: "idle", ahead: 0 });
});

it("retries failed pushes three times with 1s and 3s backoff and reports ahead", async () => {
  await writeFile(join(repo.root, "entry.md"), "unpushed\n");
  await queue.commitPaths(["entry.md"], "app: unpushed");
  const attempts = join(repo.dir, "attempts");
  // The remote refuses the push: the clone's own hooks never run.
  const hook = join(repo.remote, "hooks/pre-receive");
  await writeFile(hook, `#!/bin/sh\necho attempt >> '${attempts}'\necho retry-test >&2\nexit 1\n`, {
    mode: 0o755,
  });
  const start = Date.now();
  expect(await queue.push()).toEqual({ ok: false });
  expect(Date.now() - start).toBeGreaterThanOrEqual(4000);
  expect((await readFile(attempts, "utf8")).trim().split("\n")).toHaveLength(3);
  expect(queue.status()).toMatchObject({ state: "error", ahead: 1 });
  expect(queue.status().message).toContain("retry-test");
  await rm(hook);
  await rm(repo.remote, { recursive: true, force: true });
  expect(await queue.push()).toEqual({ ok: false });
  expect(queue.status()).toMatchObject({ state: "error", ahead: 1, lastPushAt: null });
  expect(queue.status().message).toContain("does not appear to be a git repository");
});

it("syncTick commits stray edits, pulls, then pushes", async () => {
  await save(repo.laptop, "laptop.md", "laptop\n");
  await command(repo.laptop, ["push"]);
  await writeFile(join(repo.root, "stray.md"), "stray\n");
  await syncTick(queue);
  expect(await command(repo.root, ["log", "-2", "--format=%s"])).toBe(
    "external: stray.md\nexternal: edit\n",
  );
  expect(await command(repo.root, ["status", "--porcelain=v1"])).toBe("");
  expect(await command(repo.remote, ["rev-parse", "main"])).toBe(
    await command(repo.root, ["rev-parse", "HEAD"]),
  );
  expect(queue.status()).toMatchObject({ state: "idle", ahead: 0 });
});

it("local-only pull/push are no-ops and never contact an existing remote", async () => {
  queue = new GitQueue({ root: repo.root, author: null, remote: null });
  const before = await command(repo.root, ["rev-parse", "HEAD"]);
  await save(repo.laptop, "entry.md", "remote\n");
  await command(repo.laptop, ["push"]);
  await writeFile(join(repo.root, "entry.md"), "local\n");
  await queue.commitPaths(["entry.md"], "app: local");
  expect(await queue.pull()).toEqual({ ok: true });
  expect(await queue.push()).toEqual({ ok: true });
  expect(await command(repo.root, ["rev-parse", "HEAD"])).not.toBe(before);
  expect(queue.status()).toEqual({
    state: "local",
    remote: false,
    ahead: 0,
    lastPullAt: null,
    lastPushAt: null,
    conflictFiles: [],
    message: null,
  });
});

describe("sync loop", () => {
  it("uses the configured interval, skips overlapping ticks and stops", async () => {
    const calls: string[] = [];
    let release: (() => void) | undefined;

    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    class SlowQueue extends GitQueue {
      override async commitStray() {
        calls.push("stray");
        await gate;

        return null;
      }
      override async pull() {
        calls.push("pull");

        return { ok: true };
      }
      override async push() {
        calls.push("push");

        return { ok: true };
      }
      override status(): SyncStatus {
        return { ...super.status(), ahead: 1 };
      }
    }

    const slow = new SlowQueue({ root: repo.root, author: null, remote: "origin" });
    vi.useFakeTimers();
    let ticks = 0;

    const stop = startSyncLoop(slow, {
      intervalMs: 100,
      onTick: () => {
        ticks++;
      },
    });

    try {
      await vi.advanceTimersByTimeAsync(350);
      expect(calls).toEqual(["stray"]);
      release?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toEqual(["stray", "pull", "push"]);
      expect(ticks).toBe(1);
      stop();
      await vi.advanceTimersByTimeAsync(500);
      expect(ticks).toBe(1);
    } finally {
      release?.();
      stop();
    }
  });

  it("does not push after a failed pull or try writing while blocked", async () => {
    const calls: string[] = [];

    class ConflictQueue extends GitQueue {
      override async commitStray() {
        calls.push("stray");

        return null;
      }
      override async pull() {
        calls.push("pull");

        return { ok: false };
      }
      override async push() {
        calls.push("push");

        return { ok: true };
      }
    }

    await syncTick(new ConflictQueue({ root: repo.root, author: null, remote: "origin" }));
    expect(calls).toEqual(["stray", "pull"]);
  });
});

it.each([
  ["merge", "origin"],
  ["rebase", "origin"],
  ["merge", null],
  ["rebase", null],
])(
  "preserves an in-progress manual %s and resumes after resolution (remote: %s)",
  async (operation, remote) => {
    const activeQueue = new GitQueue({ root: repo.root, author: null, remote });
    await save(repo.root, "entry.md", "server\n", "app: server");
    await save(repo.laptop, "entry.md", "laptop\n");
    await command(repo.laptop, ["push"]);
    await command(repo.root, ["fetch"]);
    await expect(
      command(
        repo.root,
        operation === "merge" ? ["merge", "origin/main"] : ["rebase", "origin/main"],
      ),
    ).rejects.toThrow();
    await writeFile(join(repo.root, "entry.md"), "manual resolution in progress\n");
    await command(repo.root, ["add", "entry.md"]);
    const before = await command(repo.root, ["status", "--porcelain=v1"]);
    await syncTick(activeQueue);
    expect(await readFile(join(repo.root, "entry.md"), "utf8")).toBe(
      "manual resolution in progress\n",
    );
    expect(await command(repo.root, ["status", "--porcelain=v1"])).toBe(before);
    expect(
      await access(
        join(repo.root, operation === "merge" ? ".git/MERGE_HEAD" : ".git/rebase-merge"),
      ),
    ).toBeUndefined();
    expect(activeQueue.blocked).toBe(true);
    await command(
      repo.root,
      operation === "merge"
        ? ["commit", "--no-edit"]
        : ["-c", "core.editor=true", "rebase", "--continue"],
    );
    expect(await activeQueue.pull()).toEqual({ ok: true });
    expect(activeQueue.blocked).toBe(false);
  },
);
