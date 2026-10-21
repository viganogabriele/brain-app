import { createHash } from "node:crypto";
import { lstat, open, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { join, posix, relative, resolve, isAbsolute } from "node:path";

import { slugOf } from "@brain/shared";
import { z } from "zod";

import { parseFrontmatter } from "./frontmatter.ts";
import { extractLinks } from "./links.ts";

import type { CompiledRules } from "./globs.ts";
import type { VaultFile } from "./types.ts";

export function isTemplatePath(path: string): boolean {
  const name = posix.basename(path);

  return name.startsWith("_") || name === "template.md";
}

export function isCandidatePath(path: string, rules: CompiledRules): boolean {
  const segments = path.split("/");

  return (
    path.endsWith(".md") &&
    segments.every(
      (segment) => segment !== "" && !segment.startsWith(".") && segment !== "node_modules",
    ) &&
    segments.every((_, index) => !rules.isIgnored(segments.slice(0, index + 1).join("/")))
  );
}

export function toVaultFile(
  path: string,
  bytes: Buffer,
  mtimeMs: number,
  rules: CompiledRules,
): VaultFile {
  const content = bytes.toString("utf8");
  const frontmatter = parseFrontmatter(content);
  const body = content.slice(frontmatter.block.end);

  return {
    path,
    slug: slugOf(path),
    content,
    hash: createHash("sha256").update(bytes).digest("hex"),
    frontmatter,
    body,
    links: extractLinks(frontmatter, body),
    isPrivate: frontmatter.fields.private === true || rules.isPrivatePath(path),
    isReadonly: rules.isReadonly(path),
    isTemplate: isTemplatePath(path),
    mtimeMs,
  };
}

const MissingFileSchema = z.object({ code: z.enum(["ENOENT", "ENOTDIR", "ELOOP"]) });

export async function readVaultFile(
  root: string,
  path: string,
  rules: CompiledRules,
): Promise<VaultFile | null> {
  if (!isCandidatePath(path, rules)) {
    return null;
  }

  const full = join(root, path);

  try {
    const parts = path.split("/");

    for (let at = root, index = 0; index < parts.length; index++) {
      at = join(at, parts[index] ?? "");

      if ((await lstat(at)).isSymbolicLink()) return null;
    }

    const [boundary, actual] = await Promise.all([realpath(root), realpath(full)]);
    const local = relative(boundary, actual);

    if (isAbsolute(local) || local === ".." || local.startsWith("../")) return null;

    if (resolve(root, path) !== full) return null;
    const handle = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW);

    try {
      const info = await handle.stat();

      if (!info.isFile()) return null;

      return toVaultFile(path, await handle.readFile(), info.mtimeMs, rules);
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (MissingFileSchema.safeParse(error).success) {
      return null;
    }

    throw error;
  }
}
