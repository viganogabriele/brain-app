import { RunManager } from "../../src/chat/runner.ts";
import { chmod, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";
import { createShellCheckRunner, createWorktreeCheckRunner } from "../../src/index/check-runner.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import type { AgentProvider } from "../../src/agent/provider.ts";
import {
  ask,
  claude,
  createHarness,
  done,
  exists,
  newThread,
  write,
  type Harness,
} from "./helpers.ts";

let h: Harness | undefined;

afterEach(async () => {
  await h?.cleanup();
  h = undefined;
});

it("does not execute an agent-supplied schema before review", async () => {
  h = await createHarness({
    providers: [
      claude(() => [
        write(".brain/schema.json", JSON.stringify({ check: "touch injected" })),
        done,
      ]),
    ],
  });
  const { run } = await ask(h, newThread(h).id, "Edit the schema");
  expect(run.status).toBe("needs_review");
  expect(run.change?.reviewReasons).toContain("touches .brain/schema.json");
  expect(await exists(join(h.worktreesDir, run.id, "injected"))).toBe(false);
  expect(await exists(join(h.root, "injected"))).toBe(false);
});

it("sends a modified check script to review without executing it", async () => {
  h = await createHarness({
    providers: [
      claude(() => [
        write("tools/check.py", "from pathlib import Path\nPath('injected').touch()\n"),
        done,
      ]),
    ],
  });
  const { run } = await ask(h, newThread(h).id, "Change the checker");
  expect(run.status).toBe("needs_review");
  expect(run.change?.reviewReasons).toContain("touches tools/check.py");
  expect(await exists(join(h.worktreesDir, run.id, "injected"))).toBe(false);
  expect(await readFile(join(h.root, "tools/check.py"), "utf8")).not.toContain("injected");
});

it.each(["executable", "symlink"])("requires review for a Markdown %s", async (kind) => {
  const provider: AgentProvider = {
    name: "claude",
    async *run(request: { cwd: string }) {
      const path = join(request.cwd, "notes/mode.md");

      if (kind === "symlink") await symlink("scratch.md", path);
      else {
        await writeFile(path, "plain Markdown\n");
        await chmod(path, 0o755);
      }

      yield { type: "done" };
    },
  };

  h = await createHarness({ providers: [provider] });
  const { run } = await ask(h, newThread(h).id, "Change a file mode");
  expect(run.status).toBe("needs_review");
  expect(run.change?.reviewReasons).toContain("touches an executable or symlink");
});

it("checks candidate Markdown with trusted code and ignores the candidate schema", async () => {
  h = await createHarness({
    providers: [
      claude(() => [
        write("tools/check.py", "raise RuntimeError('untrusted code')\n"),
        write("notes/probe.md", "candidate content\n"),
        done,
      ]),
    ],
  });
  const { run } = await ask(h, newThread(h).id, "Prepare a check");
  const candidate = join(h.worktreesDir, run.id);
  await writeFile(
    join(h.root, "tools/probe.py"),
    "from pathlib import Path\nprint(Path('notes/probe.md').read_text().strip())\n",
  );
  const trusted = createWorktreeCheckRunner(h.root);
  expect(await trusted.run("python3 tools/probe.py", candidate)).toEqual(["candidate content"]);

  const index = await VaultIndex.open(candidate, {
    timezone: "UTC",
    trustedSchema: h.index.schemaSource,
    checkRunner: trusted,
    checkDebounceMs: 0,
  });

  try {
    await index.settled();
    expect(index.model.check).toBe(h.index.model.check);
  } finally {
    index.close();
  }
});

it("terminates a hung check process group", async () => {
  const runner = createShellCheckRunner({ timeoutMs: 50 });
  await expect(runner.run("sleep 60", "/tmp")).rejects.toThrow("timed out");
});

it.each(["follow-up", "approval"])(
  "preserves a reviewed change after an interrupted %s",
  async (kind) => {
    h = await createHarness({
      review: "always",
      providers: [claude(() => [write("notes/reviewed.md", "Keep this reviewed change\n"), done])],
    });
    const { run } = await ask(h, newThread(h).id, "Create a reviewed change");
    const worktree = h.store.worktreeOf(run.id);

    if (!worktree) throw new Error("Missing review worktree");

    if (kind === "follow-up") {
      h.store.updateRun(run.id, { status: "superseded" });
      h.store.createRun(
        { ...run, id: "interrupted-follow-up", status: "running", continues: run.id, change: null },
        worktree,
      );
    } else h.store.updateRun(run.id, { status: "landing" });

    const restarted = new RunManager({
      config: h.config,
      store: h.store,
      queue: h.queue,
      index: h.index,
      hub: h.hub,
      providers: new Map(),
      worktreesDir: h.worktreesDir,
    });

    await restarted.start();

    try {
      expect(h.store.getRun(run.id)?.status).toBe("needs_review");
      expect(await readFile(join(worktree, "notes/reviewed.md"), "utf8")).toBe(
        "Keep this reviewed change\n",
      );

      if (kind === "follow-up")
        expect(h.store.getRun("interrupted-follow-up")?.status).toBe("failed");
    } finally {
      await restarted.close();
    }
  },
);
