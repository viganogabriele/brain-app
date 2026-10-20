import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";
import { command, save } from "../git/repos.ts";
import {
  MACHINE,
  ask,
  claude,
  cleanClone,
  commitCount,
  createHarness,
  done,
  head,
  lastMessage,
  newThread,
  readClone,
  rejection,
  write,
} from "./helpers.ts";
import type { Harness } from "./helpers.ts";

let h: Harness | undefined;

afterEach(async () => {
  await h?.cleanup();
  h = undefined;
});

const EDITED = "---\ntitle: Scratch\ntags: [quick, unsorted]\n---\n\nEdited by the agent.\n";

async function applied() {
  h = await createHarness({ providers: [claude(() => [write("notes/scratch.md", EDITED), done])] });
  const original = await readClone(h, "notes/scratch.md");
  const { run } = await ask(h, newThread(h).id, "Edit the scratch note");
  expect(run.status).toBe("applied");

  return { vault: h, run, original };
}

it("undoes an applied run with a revert commit and records it on the run", async () => {
  const { vault, run, original } = await applied();
  const commit = run.change?.commit ?? "";
  const before = await commitCount(vault);
  const pushes = vault.queue.pushes;
  const pulls = vault.queue.pulls;

  const result = await vault.manager.undo(commit);
  expect(vault.queue.pulls).toBe(pulls + 1);
  expect(vault.queue.pushes).toBe(pushes + 1);
  expect(result.commit).toBe(await head(vault));
  expect(await commitCount(vault)).toBe(before + 1);
  expect(await lastMessage(vault)).toBe(
    `app: undo ${commit.slice(0, 7)} agent: Edit the scratch note\n`,
  );

  expect((await command(vault.root, ["log", "-1", "--format=%an <%ae>"])).trim()).toBe(
    `${MACHINE.name} <${MACHINE.email}>`,
  );

  expect(await readClone(vault, "notes/scratch.md")).toBe(original);
  expect(await cleanClone(vault)).toEqual({ status: "", worktrees: [], branches: [] });
  expect(vault.store.getRun(run.id)?.change?.undoCommit).toBe(result.commit);
  expect(vault.store.getRun(run.id)?.status).toBe("applied");
  expect(vault.index.file("notes/scratch.md")?.content).toBe(original);

  const last = vault.events.filter((event) => event.type === "run").at(-1);
  expect(last?.type === "run" ? last.run.change?.undoCommit : null).toBe(result.commit);
});

it("accepts an abbreviated commit id", async () => {
  const { vault, run } = await applied();
  const result = await vault.manager.undo((run.change?.commit ?? "").slice(0, 8));
  expect(result.commit).toBe(await head(vault));
  expect(vault.store.getRun(run.id)?.change?.undoCommit).toBe(result.commit);
});

it("refuses a conflicting undo with a conflict error and changes nothing", async () => {
  const { vault, run } = await applied();

  await save(
    vault.root,
    "notes/scratch.md",
    "---\ntitle: Scratch\ntags: [quick, unsorted]\n---\n\nEdited by the owner.\n",
    "app: later edit",
  );

  const after = await head(vault);

  expect(await rejection(vault.manager.undo(run.change?.commit ?? ""))).toMatchObject({
    kind: "conflict",
  });
  expect(await head(vault)).toBe(after);
  expect(await command(vault.root, ["status", "--porcelain=v1"])).toBe("");
  expect(vault.store.getRun(run.id)?.change?.undoCommit).toBeNull();
});

it("refuses a commit that is not an app or agent commit, and an unknown one", async () => {
  const { vault } = await applied();
  const initial = (await command(vault.root, ["rev-list", "--max-parents=0", "HEAD"])).trim();
  const before = await head(vault);

  expect(await rejection(vault.manager.undo(initial))).toMatchObject({ kind: "invalid" });
  expect(await rejection(vault.manager.undo("abcdef0123456"))).toMatchObject({ kind: "not-found" });

  expect(await head(vault)).toBe(before);
});

it("commits stray edits first so the revert can run", async () => {
  const { vault, run } = await applied();
  await writeFile(join(vault.root, "notes/stray.md"), "stray\n");
  const result = await vault.manager.undo(run.change?.commit ?? "");
  expect(result.commit).toBe(await head(vault));
  expect(await command(vault.root, ["log", "--format=%s", "-3"])).toMatch(
    /^app: undo [0-9a-f]+ agent: Edit the scratch note\nexternal: notes\/stray\.md\nagent: /,
  );

  expect(await command(vault.root, ["status", "--porcelain=v1"])).toBe("");
});

it("refuses an undo while the clone is in a sync conflict", async () => {
  const { vault, run } = await applied();
  vault.queue.stopped = true;
  const before = await head(vault);

  expect(await rejection(vault.manager.undo(run.change?.commit ?? ""))).toMatchObject({
    kind: "sync-blocked",
  });

  expect(await head(vault)).toBe(before);
});
