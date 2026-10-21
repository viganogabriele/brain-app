import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FakeStep } from "../../src/agent/fake.ts";
import { afterEach, expect, it } from "vite-plus/test";
import { command, save } from "../git/repos.ts";
import {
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
  rejection,
  readClone,
  worktreePath,
  write,
} from "./helpers.ts";
import type { Harness } from "./helpers.ts";

let h: Harness | undefined;
let steps: (cwd: string) => FakeStep[] = () => [];

afterEach(async () => {
  await h?.cleanup();
  h = undefined;
  steps = () => [];
});

async function harness(review: "guarded" | "always" = "guarded") {
  h = await createHarness({
    providers: [claude((request) => [...steps(request.cwd), done])],
    review,
  });

  return h;
}

/** The run ended in review for exactly these reasons and left the clone and its history alone. */
async function expectReview(vault: Harness, text: string, reasons: string[]) {
  const before = await head(vault);
  const { run } = await ask(vault, newThread(vault).id, text);
  expect(run.status).toBe("needs_review");
  expect(run.change?.reviewReasons).toEqual(reasons);
  expect(run.change?.commit).toBeNull();
  expect(await head(vault)).toBe(before);
  expect(await command(vault.root, ["status", "--porcelain=v1"])).toBe("");
  expect(await exists(worktreePath(vault, run.id))).toBe(true);

  return run;
}

it("sends a deletion to review", async () => {
  steps = () => [{ kind: "delete", path: "contacts/lena-okafor.md" }];
  const vault = await harness();
  const run = await expectReview(vault, "Remove Lena", ["deletes contacts/lena-okafor.md"]);

  expect(run.change?.files).toMatchObject([
    { path: "contacts/lena-okafor.md", status: "deleted", additions: 0 },
  ]);

  expect(await exists(join(vault.root, "contacts/lena-okafor.md"))).toBe(true);
});

it("sends a rename to review", async () => {
  steps = (cwd) => [
    write("recipes/thai-green-curry.md", readFileSync(join(cwd, "recipes/green-curry.md"), "utf8")),
    { kind: "delete", path: "recipes/green-curry.md" },
  ];

  const vault = await harness();
  const run = await expectReview(vault, "Rename the curry", ["renames recipes/green-curry.md"]);

  expect(run.change?.files).toEqual([
    {
      path: "recipes/thai-green-curry.md",
      status: "renamed",
      oldPath: "recipes/green-curry.md",
      additions: 0,
      deletions: 0,
    },
  ]);
});

it("sends a change to a readonly file to review", async () => {
  steps = () => [write("notes/manifesto.md", "# House rules\n\nChanged.\n")];
  await expectReview(await harness(), "Edit the rules", ["touches notes/manifesto.md"]);
});

it("applies five files and sends six to review", async () => {
  steps = () => [1, 2, 3, 4, 5].map((n) => write(`notes/five-${n}.md`, `five ${n}\n`));
  const five = await harness();
  const { run } = await ask(five, newThread(five).id, "Five notes");
  expect(run.status).toBe("applied");
  expect(run.change?.files).toHaveLength(5);
  await five.cleanup();

  steps = () => [1, 2, 3, 4, 5, 6].map((n) => write(`notes/six-${n}.md`, `six ${n}\n`));
  h = undefined;
  const six = await harness();
  const review = await expectReview(six, "Six notes", ["changes 6 files"]);
  expect(review.change?.files).toHaveLength(6);
});

it("sends a change that adds a problem to review, ignoring problems that already existed", async () => {
  steps = () => [write("notes/linky.md", "See [[no-such-note]].\n")];
  const vault = await harness();
  const preexisting = vault.index.problems({ includePrivate: true }).length;
  expect(preexisting).toBeGreaterThan(0);
  const run = await expectReview(vault, "Add a link", ["check found 1 new problem"]);
  expect(run.change?.newProblems).toHaveLength(1);
  expect(run.change?.newProblems[0]).toMatchObject({
    kind: "unresolved-link",
    path: "notes/linky.md",
  });
});

it("counts problems reported by the vault's check command", async () => {
  steps = () => [
    write("contacts/ada-example.md", "---\nname: Ada Example\nrole: Tester\n---\n\nHello.\n"),
    write("contacts/bo-example.md", "---\nname: Bo Example\nrole: Tester\n---\n\nHello.\n"),
  ];

  const run = await expectReview(await harness(), "Add two contacts", [
    "check found 2 new problems",
  ]);

  expect(run.change?.newProblems.map((entry) => entry.kind)).toEqual(["check", "check"]);
});

it("sends every change to review when AGENT_REVIEW is always", async () => {
  steps = () => [write("notes/fine.md", "fine\n")];
  await expectReview(await harness("always"), "A harmless note", [
    "review is required for every change",
  ]);
});

it("sends a rebase conflict to review with the clone untouched", async () => {
  steps = () => [write("notes/scratch.md", "---\ntitle: Scratch\n---\n\nFrom the agent.\n")];
  const vault = await harness();
  const external = "---\ntitle: Scratch\n---\n\nFrom the owner.\n";

  vault.queue.beforeRebase = async () => {
    await save(vault.root, "notes/scratch.md", external, "external: edit");
  };

  const { run } = await ask(vault, newThread(vault).id, "Edit scratch");
  expect(run.status).toBe("needs_review");
  expect(run.change?.reviewReasons).toEqual([
    "conflicts with changes made meanwhile: notes/scratch.md",
  ]);

  expect(await readClone(vault, "notes/scratch.md")).toBe(external);
  expect(await lastMessage(vault)).toBe("external: edit\n");
  expect(await command(vault.root, ["status", "--porcelain=v1"])).toBe("");
  expect(await exists(worktreePath(vault, run.id))).toBe(true);
});

it("approves a change in review and applies it with the agent commit message", async () => {
  steps = () => [{ kind: "delete", path: "contacts/lena-okafor.md" }];
  const vault = await harness();
  const run = await expectReview(vault, "Remove Lena", ["deletes contacts/lena-okafor.md"]);
  const before = await commitCount(vault);

  const approved = await vault.manager.approve(run.id);
  expect(approved.status).toBe("applied");
  expect(approved.change?.commit).toBe(await head(vault));
  expect(approved.change?.reviewReasons).toEqual(["deletes contacts/lena-okafor.md"]);
  expect(await commitCount(vault)).toBe(before + 1);
  expect(await lastMessage(vault)).toBe("agent: update vault\n");
  expect(await exists(join(vault.root, "contacts/lena-okafor.md"))).toBe(false);
  expect(await cleanClone(vault)).toEqual({ status: "", worktrees: [], branches: [] });
  expect(vault.index.file("contacts/lena-okafor.md")).toBeUndefined();
  expect(vault.store.getRun(run.id)?.status).toBe("applied");
});

it("applies an approved change after an unrelated commit landed meanwhile", async () => {
  steps = () => [write("notes/fine.md", "fine\n")];
  const vault = await harness("always");
  const run = await expectReview(vault, "A harmless note", ["review is required for every change"]);

  await save(vault.root, "notes/other.md", "other\n", "external: other");
  const approved = await vault.manager.approve(run.id);
  expect(approved.status).toBe("applied");
  expect(await readClone(vault, "notes/fine.md")).toBe("fine\n");
  expect(await readClone(vault, "notes/other.md")).toBe("other\n");
  expect(await cleanClone(vault)).toEqual({ status: "", worktrees: [], branches: [] });
});

it("keeps a change in review when approving it would conflict with a later commit", async () => {
  steps = () => [write("notes/scratch.md", "---\ntitle: Scratch\n---\n\nFrom the agent.\n")];
  const vault = await harness("always");
  const run = await expectReview(vault, "Edit scratch", ["review is required for every change"]);
  const external = "---\ntitle: Scratch\n---\n\nFrom the owner.\n";
  await save(vault.root, "notes/scratch.md", external, "external: edit");
  const after = await head(vault);

  const approved = await vault.manager.approve(run.id);
  expect(approved.status).toBe("needs_review");
  expect(approved.change?.reviewReasons).toEqual([
    "conflicts with changes made meanwhile: notes/scratch.md",
    "review is required for every change",
  ]);

  expect(await head(vault)).toBe(after);
  expect(await readClone(vault, "notes/scratch.md")).toBe(external);
  expect(await command(vault.root, ["status", "--porcelain=v1"])).toBe("");
  expect(await exists(worktreePath(vault, run.id))).toBe(true);

  const rejected = await vault.manager.reject(run.id);
  expect(rejected.status).toBe("rejected");
  expect(await cleanClone(vault)).toEqual({ status: "", worktrees: [], branches: [] });
});

it("rejects a change in review, removing the worktree and branch", async () => {
  steps = () => [write("notes/manifesto.md", "changed\n")];
  const vault = await harness();
  const run = await expectReview(vault, "Edit the rules", ["touches notes/manifesto.md"]);
  const before = await head(vault);
  const rejected = await vault.manager.reject(run.id);
  expect(rejected.status).toBe("rejected");
  expect(rejected.finishedAt).not.toBeNull();
  expect(await head(vault)).toBe(before);
  expect(await readClone(vault, "notes/manifesto.md")).not.toBe("changed\n");
  expect(await cleanClone(vault)).toEqual({ status: "", worktrees: [], branches: [] });
  expect(await exists(worktreePath(vault, run.id))).toBe(false);
  expect(vault.store.getRun(run.id)?.status).toBe("rejected");
});

it("refuses to approve or reject a run that is not in review", async () => {
  steps = () => [write("notes/fine.md", "fine\n")];
  const vault = await harness();
  const { run } = await ask(vault, newThread(vault).id, "A note");
  expect(run.status).toBe("applied");

  for (const act of [() => vault.manager.approve(run.id), () => vault.manager.reject(run.id)]) {
    expect(await rejection(act())).toMatchObject({ kind: "conflict" });
  }

  expect(await rejection(vault.manager.approve("missing"))).toMatchObject({ kind: "not-found" });
  expect(vault.store.getRun(run.id)?.status).toBe("applied");
});

it("waits in review while the clone is in a sync conflict and applies on approval after it clears", async () => {
  steps = () => [write("notes/fine.md", "fine\n")];
  const vault = await harness();
  const blocking = vault.queue;
  blocking.beforeRebase = async () => {
    blocking.stopped = true;
  };

  const before = await head(vault);
  const { run } = await ask(vault, newThread(vault).id, "A note");
  expect(run.status).toBe("needs_review");
  expect(run.change?.reviewReasons).toEqual(["sync conflict: writes are stopped"]);
  expect(run.change?.commit).toBeNull();
  expect(await head(vault)).toBe(before);
  expect(await exists(worktreePath(vault, run.id))).toBe(true);

  expect(await rejection(vault.manager.approve(run.id))).toMatchObject({ kind: "sync-blocked" });
  expect(vault.store.getRun(run.id)?.status).toBe("needs_review");

  blocking.stopped = false;
  const approved = await vault.manager.approve(run.id);
  expect(approved.status).toBe("applied");
  expect(await readClone(vault, "notes/fine.md")).toBe("fine\n");
});

it("retries when the clone moves between the rebase and the fast-forward", async () => {
  steps = () => [write("notes/fine.md", "fine\n")];
  const vault = await harness();
  const blocking = vault.queue;
  blocking.beforeFastForward = async () => {
    await save(vault.root, "notes/other.md", "other\n", "external: other");
  };

  const { run } = await ask(vault, newThread(vault).id, "A note");
  expect(run.status).toBe("applied");
  expect(await readClone(vault, "notes/fine.md")).toBe("fine\n");
  expect(await readClone(vault, "notes/other.md")).toBe("other\n");
  expect(await command(vault.root, ["log", "--format=%s", "-3"])).toBe(
    "agent: update vault\nexternal: other\ninitial\n",
  );

  expect(await cleanClone(vault)).toEqual({ status: "", worktrees: [], branches: [] });
});
