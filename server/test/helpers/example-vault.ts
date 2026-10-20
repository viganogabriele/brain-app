import { execFile } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const exampleVault = join(import.meta.dirname, "../../../examples/vault");

export async function copyExampleVault(options: { git?: boolean } = {}): Promise<{
  root: string;
  cleanup: () => Promise<void>;
}> {
  const root = await mkdtemp(join(tmpdir(), "brain-vault-"));
  const cleanup = () => rm(root, { recursive: true, force: true });

  try {
    await cp(exampleVault, root, { recursive: true });

    if (options.git) {
      await run("git", ["init", "-b", "main"], { cwd: root });
      await run("git", ["add", "-A"], { cwd: root });
      await run("git", ["commit", "-m", "initial"], { cwd: root });
    }

    return { root, cleanup };
  } catch (error) {
    await cleanup();

    throw error;
  }
}
