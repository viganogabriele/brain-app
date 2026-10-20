import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { copyExampleVault } from "../helpers/example-vault.ts";

const exec = promisify(execFile);

export async function command(root: string, args: string[]): Promise<string> {
  return (await exec("git", args, { cwd: root })).stdout;
}

export async function save(
  root: string,
  path: string,
  content: string,
  message = "external: edit",
) {
  await writeFile(join(root, path), content);
  await command(root, ["add", "--", path]);
  await command(root, ["commit", "-m", message]);

  return (await command(root, ["rev-parse", "HEAD"])).trim();
}

export async function repos() {
  const vault = await copyExampleVault({ git: true });
  const dir = await mkdtemp(join(tmpdir(), "brain-queue-"));
  const remote = join(dir, "remote.git");
  const laptop = join(dir, "laptop");

  const cleanup = async () => {
    await vault.cleanup();
    await rm(dir, { recursive: true, force: true });
  };

  try {
    await command(dir, ["init", "--bare", "--initial-branch=main", remote]);
    await save(vault.root, "entry.md", "base\n");
    await command(vault.root, ["remote", "add", "origin", remote]);
    await command(vault.root, ["push", "-u", "origin", "main"]);
    await command(dir, ["clone", remote, laptop]);

    return { root: vault.root, dir, remote, laptop, cleanup };
  } catch (error) {
    await cleanup();

    throw error;
  }
}
