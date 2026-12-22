import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { GitQueue } from "../../src/git/queue.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { createOpsService } from "../../src/ops/service.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

import type { OpsQueue, OpsResult } from "../../src/ops/service.ts";

const exec = promisify(execFile);

export const PUBLIC = { includePrivate: false };
export const PRIVATE = { includePrivate: true };

/** An MCP client without private access. */
export const TOKEN = { includePrivate: false, hideUnresolved: true };

export async function git(root: string, args: string[]): Promise<string> {
  return (await exec("git", args, { cwd: root })).stdout;
}

export function sha256(text: string | Buffer): string {
  return createHash("sha256").update(text).digest("hex");
}

export interface OpsFixture {
  root: string;
  index: VaultIndex;
  queue: GitQueue;
  ops: ReturnType<typeof createOpsService>;
  cleanup: () => Promise<void>;
  /** Writes a file, commits it as an external edit and reloads the index. */
  seed: (path: string, content: string) => Promise<void>;
  /** sha256 of the file on disk, as a client would send it. */
  hash: (path: string) => Promise<string>;
  read: (path: string) => Promise<string>;
  head: () => Promise<string>;
  commitCount: () => Promise<number>;
  status: () => Promise<string>;
}

export async function openFixture(
  options: { queue?: (queue: GitQueue) => OpsQueue; remote?: string | null } = {},
): Promise<OpsFixture> {
  const vault = await copyExampleVault({ git: true });
  const { root } = vault;

  const index = await VaultIndex.open(root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  const queue = new GitQueue({ root, author: null, remote: options.remote ?? null });
  const ops = createOpsService({ root, index, queue: options.queue?.(queue) ?? queue });

  const read = (path: string) => readFile(join(root, path), "utf8");

  return {
    root,
    index,
    queue,
    ops,
    read,
    cleanup: async () => {
      await queue.run("settle", async () => {});
      index.close();
      await vault.cleanup();
    },
    seed: async (path, content) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
      await git(root, ["add", "--", path]);
      await git(root, ["commit", "-m", `external: seed ${path}`]);
      await index.reload();
    },
    hash: async (path) => sha256(await readFile(join(root, path))),
    head: async () => (await git(root, ["rev-parse", "HEAD"])).trim(),
    commitCount: async () => Number((await git(root, ["rev-list", "--count", "HEAD"])).trim()),
    status: () => git(root, ["status", "--porcelain=v1", "--untracked-files=all"]),
  };
}

export function expectOk(result: OpsResult) {
  if (!result.ok) {
    throw new Error(`expected success, got ${result.status} ${result.error.message}`);
  }

  return result.result;
}
