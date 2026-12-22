import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import type { Stats } from "node:fs";

/**
 * Access to vault files outside the scan. Whoever can push to the vault can plant a symlink in it, so no
 * read or write may follow one out of the vault. The vault root itself may be a symlink.
 */

/** Far more than any note needs, and little enough to parse at once. */
export const MAX_VAULT_FILE_BYTES = 1024 * 1024;

const MissingSchema = z.object({ code: z.enum(["ENOENT", "ENOTDIR"]) });
const SymlinkSchema = z.object({ code: z.literal("ELOOP") });

/** The path is there, but is not something the app may read or write. */
export class VaultPathError extends Error {}

export class VaultFileTooLarge extends VaultPathError {}

export interface VaultBytes {
  bytes: Buffer;
  mode: number;
  mtimeMs: number;
}

/** What is at a vault path, or null when nothing is. Throws when the way there leads through a symlink. */
export async function vaultEntry(root: string, path: string): Promise<Stats | null> {
  const parts = path.split("/");

  if (parts.some((part) => part === "" || part === "." || part === ".."))
    throw new VaultPathError(`${path} is not a vault path`);

  let at = root;
  let info: Stats | null = null;

  for (const part of parts) {
    if (info && !info.isDirectory()) throw new VaultPathError(`${path} is not in a folder`);
    at = join(at, part);

    try {
      info = await lstat(at);
    } catch (error) {
      if (MissingSchema.safeParse(error).success) return null;

      throw error;
    }

    if (info.isSymbolicLink()) throw new VaultPathError(`${path} goes through a symlink`);
  }

  return info;
}

/** The bytes of a regular vault file, or null when it is missing. */
export async function readVaultBytes(
  root: string,
  path: string,
  maxBytes = MAX_VAULT_FILE_BYTES,
): Promise<VaultBytes | null> {
  if ((await vaultEntry(root, path)) === null) return null;
  let handle;

  try {
    // Without O_NONBLOCK a planted named pipe would hold the open call forever.
    handle = await open(
      join(root, path),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch (error) {
    if (MissingSchema.safeParse(error).success) return null;

    if (SymlinkSchema.safeParse(error).success)
      throw new VaultPathError(`${path} goes through a symlink`);

    throw error;
  }

  try {
    const info = await handle.stat();

    if (!info.isFile()) throw new VaultPathError(`${path} is not a regular file`);

    if (info.size > maxBytes)
      throw new VaultFileTooLarge(`File is larger than ${Math.floor(maxBytes / 1024)} KiB`);

    const buffer = Buffer.alloc(info.size);
    let total = 0;

    while (total < buffer.length) {
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, total);

      if (bytesRead === 0) break;
      total += bytesRead;
    }

    return { bytes: buffer.subarray(0, total), mode: info.mode & 0o777, mtimeMs: info.mtimeMs };
  } finally {
    await handle.close();
  }
}

/** Refuses a path the app may not write: only a regular file, or a new one, in real folders of the vault. */
export async function checkWriteTarget(root: string, path: string): Promise<void> {
  const info = await vaultEntry(root, path);

  if (info && !info.isFile()) throw new VaultPathError(`${path} is not a regular file`);
}
