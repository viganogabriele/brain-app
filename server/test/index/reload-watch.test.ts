import { tmpdir } from "node:os";
import { mkdtemp, mkdir, readFile, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createShellCheckRunner } from "../../src/index/check-runner.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import type { IndexChange } from "../../src/index/vault-index.ts";
import { watchVault } from "../../src/index/watcher.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

const full = { includePrivate: true };

describe("reload, watcher and check runner", () => {
  let index: VaultIndex;
  let root: string;
  let cleanup: () => Promise<void>;
  beforeEach(async () => {
    ({ root, cleanup } = await copyExampleVault());
    index = await VaultIndex.open(root, { timezone: "UTC", checkRunner: { run: async () => [] } });
  });
  afterEach(async () => {
    index.close();
    await cleanup();
  });
  it("detects hashes, additions, deletions, schema changes and serializes reloads", async () => {
    const changes: IndexChange[] = [];
    const unsubscribe = index.onChange((change) => changes.push(change));
    const version = index.version;
    const path = "notes/scratch.md";
    const text = await readFile(join(root, path), "utf8");
    await writeFile(join(root, path), text + "\nChanged.\n");
    expect(await index.reload([path])).toEqual({
      version: version + 1,
      changed: [{ path, private: false }],
    });
    expect(await index.reload([path])).toBeNull();
    expect(index.version).toBe(version + 1);
    await writeFile(join(root, "notes/new.md"), "# New\n");

    const concurrent = await Promise.all([
      index.reload(["notes/new.md"]),
      index.reload(["notes/new.md"]),
    ]);

    expect(concurrent[0]?.changed).toEqual([{ path: "notes/new.md", private: false }]);
    expect(concurrent[1]).toBeNull();
    await unlink(join(root, "notes/new.md"));
    expect((await index.reload(["notes/new.md"]))?.changed).toEqual([
      { path: "notes/new.md", private: false },
    ]);
    await writeFile(
      join(root, ".brain/schema.json"),
      JSON.stringify({ collections: { archive: { folder: "notes", label: "Archive" } } }),
    );
    await index.reload([".brain/schema.json"]);
    expect(index.items("archive", full)?.map((item) => item.path)).toContain(path);
    expect(index.collections(full).find((collection) => collection.name === "archive")?.label).toBe(
      "Archive",
    );
    unsubscribe();
    expect(changes).toHaveLength(4);
    expect(await index.reload()).toBeNull();
  });
  it("remembers deleted private paths and tolerates malformed schema and files", async () => {
    await unlink(join(root, "contacts/jonas-weber.md"));
    expect((await index.reload(["contacts/jonas-weber.md"]))?.changed).toEqual([
      { path: "contacts/jonas-weber.md", private: true },
    ]);
    expect(index.isPrivatePath("contacts/jonas-weber.md")).toBe(true);
    await writeFile(join(root, ".brain/schema.json"), "{ broken");
    await expect(index.reload([".brain/schema.json"])).resolves.not.toBeNull();
    expect(index.problems(full)).toContainEqual(
      expect.objectContaining({ kind: "frontmatter", path: ".brain/schema.json" }),
    );
  });
  it("watches plain writes and atomic saves within two seconds and ignores excluded files", async () => {
    const watcher = watchVault(index, { debounceMs: 20 });
    const changes: IndexChange[] = [];
    index.onChange((change) => changes.push(change));

    try {
      await delay(150);
      await writeFile(join(root, "notes/scratch.md"), "# Plain write\n");
      await vi.waitFor(
        () => expect(index.item("notes/scratch.md", full)?.title).toBe("Plain write"),
        { timeout: 2000, interval: 20 },
      );
      await writeFile(join(root, "notes/.scratch.tmp"), "# Atomic write\n");
      await rename(join(root, "notes/.scratch.tmp"), join(root, "notes/scratch.md"));
      await vi.waitFor(
        () => expect(index.item("notes/scratch.md", full)?.title).toBe("Atomic write"),
        { timeout: 2000, interval: 20 },
      );
      expect(changes).toHaveLength(2);
      await writeFile(join(root, ".obsidian/ignored.md"), "# Ignore\n");
      await writeFile(join(root, "notes/ignored.txt"), "Ignore\n");
      await delay(150);
      expect(changes).toHaveLength(2);
    } finally {
      await watcher.close();
    }
  });
  it("debounces checks, attaches existing paths and versions changed results only", async () => {
    index.close();

    let lines = [
      "contacts/lena-okafor.md: no company",
      "notes/scratch.md warning",
      "unknown.md: global warning",
    ];

    const calls: string[][] = [];
    index = await VaultIndex.open(root, {
      timezone: "UTC",
      checkDebounceMs: 10,
      allowVaultCheck: true,
      checkRunner: {
        run: async (command, cwd) => {
          calls.push([command, cwd]);

          return lines;
        },
      },
    });
    const version = index.version;
    await vi.waitFor(() =>
      expect(index.problems(full).filter((problem) => problem.kind === "check")).toHaveLength(3),
    );
    expect(index.version).toBe(version + 1);
    expect(calls[0]).toEqual([index.model.check, root]);
    expect(
      index
        .problems(full)
        .filter((problem) => problem.kind === "check")
        .map((problem) => problem.path),
    ).toEqual(["contacts/lena-okafor.md", "notes/scratch.md", null]);
    await writeFile(join(root, "notes/new.md"), "# New\n");
    await index.reload(["notes/new.md"]);
    const unchangedResultsVersion = index.version;
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    await delay(20);
    expect(index.version).toBe(unchangedResultsVersion);
    lines = ["contacts/jonas-weber.md: hidden issue", "Changed global warning"];
    await writeFile(join(root, "notes/new.md"), "# Changed\n");
    await index.reload(["notes/new.md"]);
    const beforeCheck = index.version;
    await vi.waitFor(() => expect(index.version).toBe(beforeCheck + 1));
    expect(
      index
        .problems({ includePrivate: false })
        .filter((problem) => problem.kind === "check")
        .map((problem) => problem.message),
    ).toEqual(["Changed global warning"]);
  });
  it("runs shell commands in the vault, keeps stdout and reports failures and timeouts", async () => {
    const runner = createShellCheckRunner({ timeoutMs: 50 });
    expect(await runner.run("pwd", root)).toEqual([root]);
    expect(await runner.run("printf 'first\\nsecond\\n'", root)).toEqual(["first", "second"]);
    expect(await runner.run("exit 3", root)).toEqual(["Check command failed: 3"]);
    expect(await runner.run("echo 'a.md: bad'; exit 1", root)).toEqual(["a.md: bad"]);
    await expect(runner.run("sleep 1", root)).rejects.toThrow("timed out");
    index.close();
    index = await VaultIndex.open(root, {
      timezone: "UTC",
      checkDebounceMs: 0,
      allowVaultCheck: true,
      checkRunner: {
        run: async () => {
          throw new Error("Check command timed out");
        },
      },
    });
    await vi.waitFor(() =>
      expect(index.problems(full)).toContainEqual(
        expect.objectContaining({ kind: "check", path: null, message: "Check command timed out" }),
      ),
    );
  });
});

it("does not index symlink files or symlink parent directories during incremental reload", async () => {
  const directory = await mkdtemp(join(tmpdir(), "brain-symlink-"));
  const root = join(directory, "vault");
  await mkdir(root);
  await writeFile(join(directory, "secret.md"), "TOP SECRET");
  const index = await VaultIndex.open(root, { timezone: "UTC" });

  try {
    await symlink(join(directory, "secret.md"), join(root, "leak.md"));
    await symlink(directory, join(root, "outside"));
    await index.reload(["leak.md", "outside/secret.md"]);
    expect(index.item("leak.md", { includePrivate: true })).toBeNull();
    expect(index.item("outside/secret.md", { includePrivate: true })).toBeNull();
    expect(index.search("TOP SECRET", 10, { includePrivate: true })).toEqual([]);
  } finally {
    index.close();
    await rm(directory, { recursive: true, force: true });
  }
});
