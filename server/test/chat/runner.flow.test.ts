import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Message, Run } from "@brain/shared";
import type { AgentProvider } from "../../src/agent/provider.ts";
import { afterEach, expect, it } from "vite-plus/test";
import { RunManager } from "../../src/chat/runner.ts";
import { openStore } from "../../src/chat/store.ts";
import { command } from "../git/repos.ts";
import {
  agentBranches,
  ask,
  claude,
  cleanClone,
  codex,
  commitCount,
  createHarness,
  done,
  exists,
  head,
  newThread,
  readClone,
  say,
  waitFor,
  worktreePath,
  write,
} from "./helpers.ts";
import type { Harness } from "./helpers.ts";

let h: Harness | undefined;

afterEach(async () => {
  await h?.cleanup();
  h = undefined;
});

function failure(kind: "unavailable" | "other", message: string, retryAfter: string | null) {
  return { kind: "event", event: { type: "error", kind, message, retryAfter } } as const;
}

const CLEAN = { status: "", worktrees: [], branches: [] };

it("ends a question with no_changes, stores the answer and removes the worktree", async () => {
  h = await createHarness({ providers: [claude(() => [say("Marta works at Lumen Labs."), done])] });
  const thread = newThread(h);
  const before = await head(h);
  const { run } = await ask(h, thread.id, "Where does Marta work?");
  expect(run.status).toBe("no_changes");
  expect(run.change).toBeNull();
  expect(run.finishedAt).not.toBeNull();
  expect(await head(h)).toBe(before);
  expect(await cleanClone(h)).toEqual(CLEAN);
  expect(await exists(worktreePath(h, run.id))).toBe(false);
  expect(h.store.listMessages(thread.id).map((entry) => entry.text)).toEqual([
    "Where does Marta work?",
    "Marta works at Lumen Labs.",
  ]);
});

it("stops a run during a wait step: no commit, worktree gone, partial text kept", async () => {
  h = await createHarness({
    providers: [
      claude(() => [
        say("Working on it. "),
        write("notes/half.md", "half\n"),
        { kind: "wait", ms: 30_000 },
        done,
      ]),
    ],
  });

  const thread = newThread(h);
  const before = await head(h);
  const sent = h.manager.send(thread.id, { text: "Do a long thing", attachments: [] });
  const run = sent.run;

  await waitFor(
    () =>
      h?.store.getRun(run.id)?.status === "running" &&
      h.events.some((event) => event.type === "run-text"),
  );

  const vault = h;
  await waitFor(() => existsSync(join(worktreePath(vault, run.id), "notes/half.md")));
  const stopped = h.manager.stop(run.id);
  expect(stopped.status).toBe("stopped");
  await h.manager.idle();

  expect(h.store.getRun(run.id)).toMatchObject({ status: "stopped" });
  expect(h.store.getRun(run.id)?.finishedAt).not.toBeNull();
  expect(await head(h)).toBe(before);
  expect(await commitCount(h)).toBe(1);
  expect(await cleanClone(h)).toEqual(CLEAN);
  expect(await exists(worktreePath(h, run.id))).toBe(false);
  const messages = h.store.listMessages(thread.id);
  expect(messages.at(-1)).toMatchObject({
    role: "assistant",
    text: "Working on it. ",
    runId: run.id,
  });

  const events = h.events.flatMap((event) => (event.type === "run" ? [event.run.status] : []));
  expect(events.at(-1)).toBe("stopped");
  expect(events).not.toContain("landing");
});

it("drops a queued run when it is stopped", async () => {
  h = await createHarness({
    providers: [claude((request) => [say(request.prompt), { kind: "wait", ms: 100 }, done])],
  });

  const thread = newThread(h);
  const first = h.manager.send(thread.id, { text: "first", attachments: [] });
  const second = h.manager.send(thread.id, { text: "second", attachments: [] });
  expect(h.manager.stop(second.run.id).status).toBe("stopped");
  await h.manager.idle();
  expect(h.store.getRun(first.run.id)?.status).toBe("no_changes");
  expect(h.store.getRun(second.run.id)?.status).toBe("stopped");
  expect(
    h.store.listMessages(thread.id).filter((entry) => entry.role === "assistant"),
  ).toHaveLength(1);
});

it("refuses to stop a run that is not running", async () => {
  h = await createHarness({ providers: [claude(() => [say("hi"), done])] });
  const { run } = await ask(h, newThread(h).id, "hello");
  expect(() => h?.manager.stop(run.id)).toThrow(/not running/);
  expect(() => h?.manager.stop("missing")).toThrow(/not found/i);
});

it("runs one at a time in arrival order across threads", async () => {
  let active = 0;
  let peak = 0;
  const order: string[] = [];

  const slow = claude((request) => {
    order.push(request.prompt);

    return [{ kind: "wait", ms: 25 }, say(request.prompt), done];
  });

  const tracked: AgentProvider = {
    name: "claude",
    async *run(request) {
      active += 1;
      peak = Math.max(peak, active);

      try {
        yield* slow.run(request);
      } finally {
        active -= 1;
      }
    },
  };

  h = await createHarness({ providers: [tracked] });
  const a = newThread(h);
  const b = newThread(h);
  const first = h.manager.send(a.id, { text: "one", attachments: [] });
  const second = h.manager.send(b.id, { text: "two", attachments: [] });
  const third = h.manager.send(newThread(h).id, { text: "three", attachments: [] });
  expect([first, second, third].map((sent) => sent.run.status)).toEqual([
    "queued",
    "queued",
    "queued",
  ]);
  await h.manager.idle();
  expect(order).toEqual(["one", "two", "three"]);
  expect(peak).toBe(1);
  expect(h.store.getRun(third.run.id)?.status).toBe("no_changes");
});

it("lets a follow-up during review continue the same worktree and session", async () => {
  const seen: Array<{ cwd: string; sessionId: string | undefined; prompt: string }> = [];

  h = await createHarness({
    review: "always",
    providers: [
      claude((request, call) => {
        seen.push({ cwd: request.cwd, sessionId: request.sessionId, prompt: request.prompt });

        return call === 0
          ? [
              { kind: "event", event: { type: "session", sessionId: "s1" } },
              write("notes/one.md", "one\n"),
              done,
            ]
          : [say("Added the second note."), write("notes/two.md", "two\n"), done];
      }),
    ],
  });

  const thread = newThread(h);
  const { run: first } = await ask(h, thread.id, "Add the first note");
  expect(first.status).toBe("needs_review");
  const follow = h.manager.send(thread.id, { text: "Also add a second note", attachments: [] });
  expect(h.store.getRun(first.id)?.status).toBe("superseded");
  expect(follow.run.continues).toBe(first.id);
  expect(follow.run.status).toBe("queued");
  await h.manager.idle();

  const second = h.store.getRun(follow.run.id);
  expect(second?.status).toBe("needs_review");
  expect(second?.change?.files.map((file) => file.path)).toEqual(["notes/one.md", "notes/two.md"]);
  expect(seen[1]).toEqual({ cwd: seen[0]?.cwd, sessionId: "s1", prompt: "Also add a second note" });
  expect(seen[0]?.cwd).toBe(worktreePath(h, first.id));
  expect(await agentBranches(h)).toEqual([`agent/${first.id}`]);

  await expect(h.manager.approve(first.id)).rejects.toMatchObject({ kind: "conflict" });
  const approved = await h.manager.approve(follow.run.id);
  expect(approved.status).toBe("applied");
  expect(await readClone(h, "notes/one.md")).toBe("one\n");
  expect(await readClone(h, "notes/two.md")).toBe("two\n");
  expect(await cleanClone(h)).toEqual(CLEAN);
  // One change, one commit: Undo reverts both notes.
  expect(await command(h.root, ["log", "--format=%s", "-2"])).toBe(
    "agent: Add the first note\ninitial\n",
  );
  expect(approved.change?.commit).toBe((await command(h.root, ["rev-parse", "HEAD"])).trim());
  expect(await commitCount(h)).toBe(2);
  expect(await command(h.root, ["log", "-1", "--format=%an <%ae>%n%cn <%ce>"])).toBe(
    "Vault Machine <machine@example.test>\nVault Machine <machine@example.test>\n",
  );
  const undone = await h.manager.undo(approved.change?.commit ?? "");
  expect(undone.commit).toBe(await head(h));
  expect(await exists(join(h.root, "notes/one.md"))).toBe(false);
  expect(await exists(join(h.root, "notes/two.md"))).toBe(false);
});

it("claims review synchronously before concurrent follow-up sends or approvals", async () => {
  h = await createHarness({
    review: "always",
    providers: [claude(() => [write("notes/fine.md", "fine\n"), done])],
  });
  const thread = newThread(h);
  const { run } = await ask(h, thread.id, "Add a note");
  expect(run.status).toBe("needs_review");

  const approval = h.manager.approve(run.id);
  expect(h.store.getRun(run.id)?.status).toBe("landing");
  const concurrent = h.manager.send(thread.id, { text: "Another request", attachments: [] });
  expect(concurrent.run.continues).toBeNull();
  await expect(h.manager.approve(run.id)).rejects.toMatchObject({ kind: "conflict" });
  expect((await approval).status).toBe("applied");
  await h.manager.idle();
});

it("waits for an approval already landing before close completes", async () => {
  h = await createHarness({
    review: "always",
    providers: [claude(() => [write("notes/fine.md", "fine\n"), done])],
  });
  const thread = newThread(h);
  const { run } = await ask(h, thread.id, "Add a note");
  const vault = h;
  let release: (() => void) | undefined;
  let entered: (() => void) | undefined;

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });

  vault.queue.beforeFastForward = async () => {
    entered?.();
    await gate;
  };

  const approval = vault.manager.approve(run.id);
  await started;
  const closing = vault.manager.close();
  expect(() => vault.manager.send(thread.id, { text: "Late message", attachments: [] })).toThrow(
    /shutting down/i,
  );
  release?.();
  expect((await approval).status).toBe("applied");
  await closing;
  expect(vault.store.getRun(run.id)?.status).toBe("applied");
});

it("treats a follow-up that cancels the pending edit as no_changes", async () => {
  let original = "";
  h = await createHarness({
    review: "always",
    providers: [
      claude((_request, call) =>
        call === 0
          ? [write("notes/scratch.md", "changed\n"), done]
          : [write("notes/scratch.md", original), done],
      ),
    ],
  });
  original = await readClone(h, "notes/scratch.md");
  const thread = newThread(h);
  const first = await ask(h, thread.id, "Change note");
  expect(first.run.status).toBe("needs_review");
  const follow = h.manager.send(thread.id, { text: "Undo that edit", attachments: [] });
  await h.manager.idle();
  expect(h.store.getRun(follow.run.id)?.status).toBe("no_changes");
  expect(await readClone(h, "notes/scratch.md")).toBe(original);
  expect(await commitCount(h)).toBe(1);
});

it("falls back to the next provider in a fresh worktree, seeded with the thread, and pins the thread", async () => {
  const codexSeen: Array<{
    cwd: string;
    prompt: string;
    sessionId: string | undefined;
    partial: boolean;
  }> = [];

  const retryAfter = "2026-10-20T14:00:00.000Z";

  h = await createHarness({
    providers: [
      claude((_request, call) =>
        call === 0
          ? [say("Earlier answer."), done]
          : [
              say("partial"),
              write("notes/partial.md", "partial\n"),
              failure("unavailable", "Claude usage limit reached", retryAfter),
            ],
      ),
      codex((request) => {
        codexSeen.push({
          cwd: request.cwd,
          prompt: request.prompt,
          sessionId: request.sessionId,
          partial: existsSync(join(request.cwd, "notes/partial.md")),
        });

        return [say("Done via codex."), write("notes/by-codex.md", "codex\n"), done];
      }),
    ],
  });

  const thread = newThread(h);
  await ask(h, thread.id, "first question");
  const { run } = await ask(h, thread.id, "now add a note");
  expect(run.status).toBe("applied");
  expect(run.provider).toBe("codex");
  expect(run.fallbackReason).toBe("Claude limit reached");
  expect(run.model).toBe("default");

  expect(codexSeen).toHaveLength(1);
  expect(codexSeen[0]?.cwd).toBe(worktreePath(h, run.id));
  expect(codexSeen[0]?.partial).toBe(false);
  expect(codexSeen[0]?.sessionId).toBeUndefined();
  expect(codexSeen[0]?.prompt).toContain("User: first question");
  expect(codexSeen[0]?.prompt).toContain("Assistant: Earlier answer.");
  expect(codexSeen[0]?.prompt.endsWith("now add a note")).toBe(true);
  expect(codexSeen[0]?.prompt).not.toContain("User: now add a note");

  expect(await exists(join(h.root, "notes/partial.md"))).toBe(false);
  expect(await readClone(h, "notes/by-codex.md")).toBe("codex\n");
  expect(await cleanClone(h)).toEqual(CLEAN);
  expect(h.store.getThread(thread.id)).toMatchObject({
    pinnedProvider: "codex",
    pinnedUntil: retryAfter,
  });

  const texts = h.store.listMessages(thread.id).map((entry) => entry.text);
  expect(texts.at(-1)).toBe("Done via codex.");

  const next = await ask(h, thread.id, "and one more question");
  expect(next.run.provider).toBe("codex");
  expect(next.run.fallbackReason).toBeNull();
  expect(codexSeen).toHaveLength(2);
});

it("pins for 30 minutes without a reset time, then goes back to the first provider", async () => {
  let claudeCalls = 0;

  h = await createHarness({
    providers: [
      claude(() => {
        claudeCalls += 1;

        return claudeCalls === 1
          ? [failure("unavailable", "not logged in", null)]
          : [say("claude again"), done];
      }),
      codex(() => [say("codex answer"), done]),
    ],
  });

  const thread = newThread(h);
  const first = await ask(h, thread.id, "one");
  expect(first.run).toMatchObject({
    status: "no_changes",
    provider: "codex",
    fallbackReason: "Claude unavailable",
  });
  expect(h.store.getThread(thread.id)).toMatchObject({
    pinnedProvider: "codex",
    pinnedUntil: "2026-10-20T12:30:00.000Z",
  });

  expect((await ask(h, thread.id, "two")).run.provider).toBe("codex");
  expect(claudeCalls).toBe(1);
  h.clock.time = new Date("2026-10-20T12:31:00.000Z");
  expect((await ask(h, thread.id, "three")).run.provider).toBe("claude");
  expect(claudeCalls).toBe(2);
});

it("does not fall back on other errors and fails the run cleanly", async () => {
  let codexCalls = 0;

  h = await createHarness({
    providers: [
      claude(() => [write("notes/half.md", "half\n"), failure("other", "the edit failed", null)]),
      codex(() => {
        codexCalls += 1;

        return [done];
      }),
    ],
  });

  const { run } = await ask(h, newThread(h).id, "break");
  expect(run.status).toBe("failed");
  expect(run.error).toBe("the edit failed");
  expect(run.provider).toBe("claude");
  expect(codexCalls).toBe(0);
  expect(await cleanClone(h)).toEqual(CLEAN);
  expect(await exists(worktreePath(h, run.id))).toBe(false);
});

it("fails when the last provider is unavailable", async () => {
  h = await createHarness({
    providers: [
      claude(() => [failure("unavailable", "Claude usage limit reached", null)]),
      codex(() => [failure("unavailable", "Codex usage limit reached", null)]),
    ],
  });

  const thread = newThread(h);
  const { run } = await ask(h, thread.id, "anything");
  expect(run.status).toBe("failed");
  expect(run.error).toBe("Codex usage limit reached");
  expect(run.provider).toBe("codex");
  expect(await cleanClone(h)).toEqual(CLEAN);
});

it("fails a run whose provider ends without finishing or throws, and keeps going", async () => {
  h = await createHarness({
    providers: [
      claude((_request, call) => {
        if (call === 0) return [say("cut off")];

        if (call === 1) throw new Error("spawn exploded");

        return [say("fine"), done];
      }),
    ],
  });

  const thread = newThread(h);
  const first = await ask(h, thread.id, "one");
  expect(first.run).toMatchObject({ status: "failed", error: "provider ended without finishing" });
  const second = await ask(h, thread.id, "two");
  expect(second.run).toMatchObject({ status: "failed", error: "spawn exploded" });
  const third = await ask(h, thread.id, "three");
  expect(third.run.status).toBe("no_changes");
  expect(await cleanClone(h)).toEqual(CLEAN);
});

it("keeps the committed work of a continued run when a fallback happens", async () => {
  const seen: boolean[] = [];

  h = await createHarness({
    review: "always",
    providers: [
      claude((_request, call) =>
        call === 0
          ? [write("notes/one.md", "one\n"), done]
          : [write("notes/partial.md", "partial\n"), failure("unavailable", "limit", null)],
      ),
      codex((request) => {
        seen.push(
          existsSync(join(request.cwd, "notes/one.md")),
          existsSync(join(request.cwd, "notes/partial.md")),
        );

        return [write("notes/two.md", "two\n"), done];
      }),
    ],
  });

  const thread = newThread(h);
  const { run: first } = await ask(h, thread.id, "first");
  const { run } = await ask(h, thread.id, "second");
  expect(seen).toEqual([true, false]);
  expect(run).toMatchObject({ status: "needs_review", provider: "codex", continues: first.id });
  expect(run.change?.files.map((file) => file.path)).toEqual(["notes/one.md", "notes/two.md"]);
});

it("rejects a message for an unknown thread, and when no provider is configured", async () => {
  h = await createHarness({ providers: [claude(() => [done])] });
  expect(() => h?.manager.send("missing", { text: "hi", attachments: [] })).toThrow(/not found/i);
  await h.cleanup();

  h = await createHarness({ providers: [] });
  const thread = newThread(h);
  expect(() => h?.manager.send(thread.id, { text: "hi", attachments: [] })).toThrow(/disabled/i);
});

it("recovers after a restart: fails interrupted runs, runs queued ones, drops strays", async () => {
  const store = openStore(":memory:");
  const seen: string[] = [];

  h = await createHarness({
    store,
    providers: [
      claude((request) => {
        seen.push(request.prompt);

        return [say(`done ${request.prompt}`), done];
      }),
    ],
  });

  const vault = h;
  const thread = newThread(h);

  function seed(id: string, status: Run["status"], text: string): Run {
    const message: Message = {
      id: `m-${id}`,
      threadId: thread.id,
      role: "user",
      text,
      attachments: [],
      runId: null,
      tools: [],
      createdAt: "2026-10-20T11:00:00.000Z",
    };

    const run: Run = {
      id,
      threadId: thread.id,
      messageId: message.id,
      status,
      provider: "claude",
      model: "sonnet",
      continues: null,
      fallbackReason: null,
      createdAt: "2026-10-20T11:00:00.000Z",
      startedAt: null,
      finishedAt: null,
      change: null,
      error: null,
    };

    store.addMessage(message);
    store.createRun(run, status === "queued" ? null : worktreePath(vault, id));

    return run;
  }

  for (const id of ["running-run", "landing-run", "review-run", "lost-review-run"]) {
    await h.queue.addWorktree(worktreePath(h, id), `agent/${id}`);
  }

  await writeFile(join(worktreePath(h, "running-run"), "half.md"), "half\n");
  await mkdir(join(h.worktreesDir, "stray-dir"), { recursive: true });
  await writeFile(join(h.worktreesDir, "stray-dir", "file.txt"), "stray\n");
  seed("running-run", "running", "interrupted one");
  seed("landing-run", "landing", "interrupted two");
  seed("review-run", "needs_review", "reviewing");
  seed("lost-review-run", "needs_review", "lost");
  seed("queued-run", "queued", "still queued");
  await rm(worktreePath(h, "lost-review-run"), { recursive: true, force: true });

  const restarted = new RunManager({
    config: h.config,
    store,
    queue: h.queue,
    index: h.index,
    hub: h.hub,
    providers: new Map([
      [
        "claude",
        claude((request) => {
          seen.push(request.prompt);

          return [say(`done ${request.prompt}`), done];
        }),
      ],
    ]),
    worktreesDir: h.worktreesDir,
  });

  await restarted.start();
  await restarted.idle();

  expect(store.getRun("running-run")).toMatchObject({
    status: "failed",
    error: "interrupted by a restart",
  });
  expect(store.getRun("landing-run")).toMatchObject({
    status: "failed",
    error: "interrupted by a restart",
  });
  expect(store.getRun("lost-review-run")?.status).toBe("failed");
  expect(store.getRun("review-run")?.status).toBe("needs_review");
  expect(store.getRun("queued-run")?.status).toBe("no_changes");
  expect(seen).toHaveLength(1);
  expect(seen[0]?.endsWith("still queued")).toBe(true);
  expect(await exists(worktreePath(h, "running-run"))).toBe(false);
  expect(await exists(worktreePath(h, "landing-run"))).toBe(false);
  expect(await exists(join(h.worktreesDir, "stray-dir"))).toBe(false);
  expect(await exists(worktreePath(h, "review-run"))).toBe(true);
  expect(await agentBranches(h)).toEqual(["agent/review-run"]);
  expect(await command(h.root, ["status", "--porcelain=v1"])).toBe("");
});

it("keeps the messages of each thread apart", async () => {
  h = await createHarness({
    providers: [claude((request) => [say(`re: ${request.prompt}`), done])],
  });
  const a = newThread(h);
  const b = newThread(h);
  await ask(h, a.id, "alpha");
  await ask(h, b.id, "beta");
  expect(h.store.listMessages(a.id).map((entry) => entry.text)).toEqual(["alpha", "re: alpha"]);
  expect(h.store.listMessages(b.id).map((entry) => entry.text)).toEqual(["beta", "re: beta"]);
});

it("routes an explicitly selected OpenAI model to Codex instead of the first configured provider", async () => {
  const selected: string[] = [];
  h = await createHarness({
    providers: [
      claude(() => {
        throw new Error("Claude must not be selected");
      }),
      codex((request) => {
        selected.push(request.model ?? "default");

        return [say("OpenAI response"), done];
      }),
    ],
  });
  const thread = newThread(h);
  h.manager.updateThread(thread.id, { model: "codex:gpt-test" });
  const result = await ask(h, thread.id, "Hello");
  expect(result.run.provider).toBe("codex");
  expect(result.run.model).toBe("gpt-test");
  expect(selected).toEqual(["gpt-test"]);
});
