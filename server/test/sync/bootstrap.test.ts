import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { git } from "../../src/git/run.ts";
import { GitQueue } from "../../src/git/queue.ts";
import { ensureVaultClone, vaultHasRepository } from "../../src/sync/bootstrap.ts";

const run = promisify(execFile);
const cleanups: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();

  for (const path of cleanups.splice(0)) await rm(path, { recursive: true, force: true });
});

async function temp(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "brain-bootstrap-"));
  cleanups.push(path);

  return path;
}

async function bareRemote(withCommit: boolean): Promise<string> {
  const root = await temp();
  const remote = join(root, "vault.git");
  await run("git", ["init", "--bare", "-b", "main", remote]);

  if (withCommit) {
    const seed = join(root, "seed");
    await run("git", ["clone", remote, seed]);
    await writeFile(join(seed, "note.md"), "# Hello\n");
    await run("git", ["add", "-A"], { cwd: seed });
    await run(
      "git",
      ["-c", "user.name=T", "-c", "user.email=t@example.test", "commit", "-m", "seed"],
      {
        cwd: seed,
      },
    );
    await run("git", ["push", "origin", "HEAD:refs/heads/main"], { cwd: seed });
  }

  return remote;
}

describe("vault bootstrap", () => {
  it("never syncs a parent repository or silently ignores a broken clone", async () => {
    const parent = await temp();
    await run("git", ["init", "-q", parent]);
    const vault = join(parent, "vault");
    await mkdir(vault);
    expect(await vaultHasRepository(parent)).toBe(true);
    expect(await vaultHasRepository(vault)).toBe(false);
    expect((await git(vault, ["rev-parse", "--show-toplevel"])).code).not.toBe(0);
    await mkdir(join(vault, ".git"));
    await expect(vaultHasRepository(vault)).rejects.toThrow("Cannot open the vault Git repository");
  });

  it("clones an existing repository on first start, then leaves the clone alone", async () => {
    const remote = await bareRemote(true);
    const vault = join(await temp(), "vault");

    expect(await ensureVaultClone(vault, remote, "origin")).toBe("cloned");
    expect(await readFile(join(vault, "note.md"), "utf8")).toBe("# Hello\n");
    expect(await ensureVaultClone(vault, remote, "origin")).toBe("existing");
  });

  it("starts from an empty repository and creates its branch with the first push", async () => {
    const remote = await bareRemote(false);
    const vault = join(await temp(), "vault");

    expect(await ensureVaultClone(vault, remote, "origin")).toBe("cloned-empty");

    const queue = new GitQueue({
      root: vault,
      author: { name: "Ada", email: "ada@example.test" },
      remote: "origin",
    });

    expect((await queue.pull()).ok).toBe(true);
    await writeFile(join(vault, "first.md"), "# First\n");
    await queue.commitStray();
    expect((await queue.push()).ok).toBe(true);

    const { stdout } = await run("git", ["--git-dir", remote, "log", "--format=%s", "main"]);
    expect(stdout.trim()).not.toBe("");
  });

  it("refuses to clone over a folder that has other files", async () => {
    const vault = join(await temp(), "vault");
    await mkdir(vault);
    await writeFile(join(vault, "keep.txt"), "mine");

    await expect(ensureVaultClone(vault, await bareRemote(true), "origin")).rejects.toThrow(
      "not empty",
    );
  });

  it("reports an unreachable repository with git's reason", async () => {
    const vault = join(await temp(), "vault");

    await expect(
      ensureVaultClone(vault, join(await temp(), "missing.git"), "origin"),
    ).rejects.toThrow("Could not clone the vault");
  });

  it("never shows the token of the vault's URL when git fails", async () => {
    // A stand-in for ssh prints git's own message for a token used as the user name.
    vi.stubEnv(
      "GIT_SSH_COMMAND",
      "echo \"fatal: could not read Password for 'https://hunter2@host.invalid'\" >&2; exit 128; ssh",
    );
    const remote = "git@host.invalid:you/vault.git";
    const vault = join(await temp(), "vault");

    await expect(ensureVaultClone(vault, remote, "origin")).rejects.toThrow(
      "could not read Password for 'https://***@host.invalid'",
    );

    const clone = await temp();
    await run("git", ["init", "-q", "-b", "main", clone]);
    const queue = new GitQueue({ root: clone, author: null, remote });
    expect((await queue.pull()).ok).toBe(false);
    expect(queue.status().message).toContain("https://***@host.invalid");
    expect(JSON.stringify(queue.status())).not.toContain("hunter2");
  });
});
