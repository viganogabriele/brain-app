import { lstat, mkdir, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import { git } from "../git/run.ts";

export type CloneOutcome = "existing" | "cloned" | "cloned-empty";

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);

    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;

    throw error;
  }
}

/** Never let Git discover and synchronise a parent folder when a vault has no repository. */
export async function vaultHasRepository(vaultPath: string): Promise<boolean> {
  if (!(await exists(join(vaultPath, ".git")))) return false;

  const result = await git(vaultPath, ["rev-parse", "--is-inside-work-tree", "--show-prefix"]);

  if (result.code !== 0 || result.stdout.trim() !== "true")
    throw new Error(
      "Cannot open the vault Git repository. Check its integrity, permissions and BRAIN_UID/BRAIN_GID.",
    );

  return true;
}

/**
 * First start from a remote vault: when VAULT_REPO is set and VAULT_PATH is not a clone yet, clone it
 * (over the deploy key's SSH, with the pinned host keys of GIT_SSH_COMMAND). An empty repository is fine:
 * the first commit the app makes creates its branch on push. A clone that already exists is left as it
 * is; a non-empty folder that is not a clone is refused rather than overwritten.
 */
export async function ensureVaultClone(
  vaultPath: string,
  repository: string | null,
  remoteName: string,
): Promise<CloneOutcome> {
  if (await exists(join(vaultPath, ".git"))) return "existing";

  if (repository === null) return "existing";

  if ((await exists(vaultPath)) && (await readdir(vaultPath)).length > 0)
    throw new Error(
      `VAULT_PATH ${vaultPath} is not empty and not a git clone: move its content away or point VAULT_PATH at an empty folder`,
    );

  await mkdir(dirname(vaultPath), { recursive: true });

  const cloned = await git(
    dirname(vaultPath),
    ["clone", "--origin", remoteName, "--", repository, vaultPath],
    {
      timeoutMs: 10 * 60_000,
    },
  );

  if (cloned.code !== 0)
    throw new Error(
      `Could not clone the vault from VAULT_REPO: ${cloned.stderr.trim() || cloned.stdout.trim()}`,
    );

  const head = await git(vaultPath, ["rev-parse", "--verify", "--quiet", "HEAD"]);

  return head.code === 0 ? "cloned" : "cloned-empty";
}
