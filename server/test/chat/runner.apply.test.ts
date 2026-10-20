import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { RunRequest } from "../../src/agent/provider.ts";
import { afterEach, expect, it } from "vite-plus/test";
import { command } from "../git/repos.ts";
import {
  MACHINE,
  agentBranches,
  ask,
  claude,
  cleanClone,
  commitCount,
  createHarness,
  done,
  exists,
  head,
  lastMessage,
  newThread,
  readClone,
  runEvents,
  say,
  worktreePath,
  write,
} from "./helpers.ts";
import type { Harness } from "./helpers.ts";

let h: Harness | undefined;

afterEach(async () => {
  await h?.cleanup();
  h = undefined;
});

const SCRATCH =
  "---\ntitle: Scratch\ntags: [quick, unsorted]\n---\n\nSourdough starter fed at 8.\n";

it("applies a one-file edit as exactly one agent commit and cleans up", async () => {
  const requests: RunRequest[] = [];

  h = await createHarness({
    providers: [
      claude((request) => {
        requests.push(request);

        return [
          { kind: "event", event: { type: "session", sessionId: "session-1" } },
          say("Updated "),
          say("the note."),
          {
            kind: "event",
            event: {
              type: "tool",
              step: { id: "t1", name: "Edit", kind: "edit", summary: "edit notes/scratch.md" },
            },
          },
          write("notes/scratch.md", SCRATCH),
          done,
        ];
      }),
    ],
  });

  const before = await commitCount(h);
  const thread = newThread(h);

  const { message, run } = await ask(h, thread.id, "Fix the scratch note\nand be careful", {
    attachments: ["notes/scratch.md"],
  });

  expect(run.status).toBe("applied");
  expect(run.provider).toBe("claude");
  expect(run.model).toBe("sonnet");
  expect(run.continues).toBeNull();
  expect(run.fallbackReason).toBeNull();
  expect(run.error).toBeNull();
  expect(run.startedAt).not.toBeNull();
  expect(run.finishedAt).not.toBeNull();
  expect(run.messageId).toBe(message.id);

  expect(run.change).toEqual({
    files: [
      { path: "notes/scratch.md", status: "modified", oldPath: null, additions: 1, deletions: 1 },
    ],
    additions: 1,
    deletions: 1,
    newProblems: [],
    reviewReasons: [],
    commit: await head(h),
    undoCommit: null,
  });

  expect(await commitCount(h)).toBe(before + 1);
  expect(h.queue.pulls).toBe(1);
  expect(await lastMessage(h)).toBe("agent: Fix the scratch note\n");

  expect((await command(h.root, ["log", "-1", "--format=%an <%ae>|%cn <%ce>"])).trim()).toBe(
    `${MACHINE.name} <${MACHINE.email}>|${MACHINE.name} <${MACHINE.email}>`,
  );

  expect((await lastMessage(h)).toLowerCase()).not.toContain("co-authored-by");
  expect(await readClone(h, "notes/scratch.md")).toBe(SCRATCH);
  expect(await cleanClone(h)).toEqual({ status: "", worktrees: [], branches: [] });
  expect(await exists(worktreePath(h, run.id))).toBe(false);
  expect(h.index.file("notes/scratch.md")?.content).toBe(SCRATCH);

  expect(runEvents(h)).toEqual([
    "message:user",
    "run:queued",
    "run:running",
    "run-text",
    "run-text",
    "run-tool",
    "message:assistant",
    "run:landing",
    "run:applied",
  ]);

  const texts = h.events.flatMap((event) => (event.type === "run-text" ? [event.text] : []));
  expect(texts).toEqual(["Updated ", "the note."]);

  const messages = h.store.listMessages(thread.id);
  expect(messages.map((entry) => entry.role)).toEqual(["user", "assistant"]);
  expect(messages[0]?.attachments).toEqual(["notes/scratch.md"]);
  expect(messages[1]).toMatchObject({ text: "Updated the note.", runId: run.id });
  expect(messages[1]?.tools).toEqual([
    { id: "t1", name: "Edit", kind: "edit", summary: "edit notes/scratch.md" },
  ]);

  expect(h.store.getThread(thread.id)?.title).toBe("Fix the scratch note");
  expect(h.store.getSession(thread.id, "claude")).toBe("session-1");

  const request = requests[0];
  expect(request?.cwd).toBe(worktreePath(h, run.id));
  expect(request?.prompt).toBe("Fix the scratch note\nand be careful");
  expect(request?.model).toBe("sonnet");
  expect(request?.sessionId).toBeUndefined();

  expect(request?.allowedTools).toEqual([
    "Read",
    "Edit",
    "Write",
    "Glob",
    "Grep",
    "Bash(python3 tools/check.py)",
  ]);

  expect(request?.appendSystemPrompt).toContain("Today is 2026-10-20");
  expect(request?.appendSystemPrompt).toContain("notes/scratch.md");
  expect(request?.appendSystemPrompt).toContain("notes/manifesto.md");
  expect(request?.appendSystemPrompt).toContain("python3 tools/check.py");
});

it("uses the first line of the message, at most 60 characters, as the commit subject", async () => {
  h = await createHarness({ providers: [claude(() => [write("notes/a.md", "a\n"), done])] });
  const thread = newThread(h);
  const long = "x".repeat(90);
  await ask(h, thread.id, `${long}\nsecond line`);
  expect(await lastMessage(h)).toBe(`agent: ${"x".repeat(60)}\n`);
  expect(h.store.getThread(thread.id)?.title).toBe("x".repeat(60));
});

it("keeps the title of a thread that already has one and picks the deep model on request", async () => {
  const requests: RunRequest[] = [];

  h = await createHarness({
    providers: [
      claude((request) => {
        requests.push(request);

        return [say("ok"), done];
      }),
    ],
  });

  const thread = newThread(h, "My thread");
  const { run } = await ask(h, thread.id, "Think hard", { model: "deep" });
  expect(run.status).toBe("no_changes");
  expect(run.model).toBe("opus");
  expect(requests[0]?.model).toBe("opus");
  expect(h.store.getThread(thread.id)).toMatchObject({ title: "My thread", model: "deep" });

  await ask(h, thread.id, "And again");
  expect(requests[1]?.model).toBe("opus");
});

it("applies a change that adds a new file and counts additions", async () => {
  h = await createHarness({
    providers: [claude(() => [write("notes/new.md", "# New\n\nOne line.\n"), done])],
  });

  const { run } = await ask(h, newThread(h).id, "Add a note");
  expect(run.status).toBe("applied");
  expect(run.change?.files).toEqual([
    { path: "notes/new.md", status: "added", oldPath: null, additions: 3, deletions: 0 },
  ]);

  expect(await readClone(h, "notes/new.md")).toBe("# New\n\nOne line.\n");
  expect(await agentBranches(h)).toEqual([]);
  expect(await exists(join(h.worktreesDir, run.id))).toBe(false);
});

it("commits stray edits in the clone before fast-forwarding instead of failing", async () => {
  h = await createHarness({ providers: [claude(() => [write("notes/a.md", "a\n"), done])] });
  await writeFile(join(h.root, "notes/stray.md"), "stray\n");
  const { run } = await ask(h, newThread(h).id, "Add a note");
  expect(run.status).toBe("applied");
  expect(await readClone(h, "notes/stray.md")).toBe("stray\n");
  expect(await command(h.root, ["log", "--format=%s", "-3"])).toBe(
    "agent: Add a note\nexternal: notes/stray.md\ninitial\n",
  );
});
