import { createHash } from "node:crypto";
import { posix } from "node:path";

import { slugOf } from "@brain/shared";

import { parseFrontmatter } from "./frontmatter.ts";
import { extractLinks } from "./links.ts";
import { isPrivateFrontmatter } from "./privacy.ts";
import { readVaultBytes, VaultFileTooLarge, VaultPathError } from "./safe-path.ts";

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
    isPrivate: isPrivateFrontmatter(frontmatter) || rules.isPrivatePath(path),
    isReadonly: rules.isReadonly(path),
    isTemplate: isTemplatePath(path),
    mtimeMs,
  };
}

/** Null when there is no such regular file. Throws when it is there but cannot be read or is too large. */
export async function readVaultFile(
  root: string,
  path: string,
  rules: CompiledRules,
): Promise<VaultFile | null> {
  if (!isCandidatePath(path, rules)) {
    return null;
  }

  try {
    const file = await readVaultBytes(root, path);

    return file && toVaultFile(path, file.bytes, file.mtimeMs, rules);
  } catch (error) {
    if (error instanceof VaultPathError && !(error instanceof VaultFileTooLarge)) return null;

    throw error;
  }
}
