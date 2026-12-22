import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  checkWriteTarget,
  MAX_VAULT_FILE_BYTES,
  readVaultBytes,
  vaultEntry,
  VaultFileTooLarge,
  VaultPathError,
} from "../../src/vault/safe-path.ts";

let directory: string;
let root: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "brain-safe-path-"));
  root = join(directory, "vault");
  await mkdir(join(root, "notes/deep"), { recursive: true });
  await mkdir(join(directory, "outside/deep"), { recursive: true });
  await writeFile(join(root, "notes/deep/a.md"), "inside");
  await writeFile(join(directory, "outside/deep/a.md"), "outside");
  await symlink(join(directory, "outside/deep/a.md"), join(root, "file.md"));
  await symlink(join(directory, "outside"), join(root, "folder"));
  await symlink("/dev/zero", join(root, "zero.md"));
  await symlink(join(directory, "missing"), join(root, "dangling.md"));
});

afterEach(() => rm(directory, { recursive: true, force: true }));

const LINKED = ["file.md", "folder/deep/a.md", "folder/new.md", "zero.md", "dangling.md"];

describe("readVaultBytes", () => {
  it("reads a regular file, and answers null when there is none", async () => {
    expect((await readVaultBytes(root, "notes/deep/a.md"))?.bytes.toString()).toBe("inside");
    expect(await readVaultBytes(root, "notes/none.md")).toBeNull();
    expect(await readVaultBytes(root, "none/a.md")).toBeNull();
  });

  it.each(LINKED)("refuses %s, which leads through a symlink", async (path) => {
    await expect(readVaultBytes(root, path)).rejects.toThrow(VaultPathError);
  });

  it("refuses what is not a regular file without waiting for it, and paths out of the vault", async () => {
    await promisify(execFile)("mkfifo", [join(root, "pipe.md")]);

    for (const path of ["pipe.md", "notes", "../outside/deep/a.md", "/etc/hostname", "notes/../a"])
      await expect(readVaultBytes(root, path)).rejects.toThrow(VaultPathError);
  });

  it("refuses a file above the cap", async () => {
    await writeFile(join(root, "large.md"), Buffer.alloc(MAX_VAULT_FILE_BYTES + 1));
    await expect(readVaultBytes(root, "large.md")).rejects.toThrow(VaultFileTooLarge);
    await expect(readVaultBytes(root, "notes/deep/a.md", 5)).rejects.toThrow(VaultFileTooLarge);
  });

  it("allows the vault itself to be a symlink", async () => {
    await symlink(root, join(directory, "vault-link"));
    const file = await readVaultBytes(join(directory, "vault-link"), "notes/deep/a.md");
    expect(file?.bytes.toString()).toBe("inside");
  });
});

describe("checkWriteTarget", () => {
  it("allows existing files, new files and new folders", async () => {
    for (const path of ["notes/deep/a.md", "notes/new.md", "new/folder/a.md"])
      await expect(checkWriteTarget(root, path)).resolves.toBeUndefined();
  });

  it.each([...LINKED, "notes", "notes/deep/a.md/b.md", "../a.md"])("refuses %s", async (path) => {
    await expect(checkWriteTarget(root, path)).rejects.toThrow(VaultPathError);
  });
});

it("vaultEntry tells what is at a path", async () => {
  expect((await vaultEntry(root, "notes"))?.isDirectory()).toBe(true);
  expect(await vaultEntry(root, "nowhere")).toBeNull();
  await expect(vaultEntry(root, "folder")).rejects.toThrow(VaultPathError);
});
