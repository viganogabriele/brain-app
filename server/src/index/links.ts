import { linkKey } from "@brain/shared";
import type { LinkRef } from "@brain/shared";
import type { VaultFile } from "../vault/types.ts";

export function linkResolver(files: VaultFile[]): (target: string) => string | null {
  const slugs = new Map<string, string>();
  const paths = new Map<string, string>();

  for (const file of files.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const slug = linkKey(file.slug);

    if (!slugs.has(slug)) slugs.set(slug, file.path);
    paths.set(linkKey(file.path), file.path);
  }

  return (target) => {
    const key = linkKey(target);

    return (key.includes("/") ? paths : slugs).get(key) ?? null;
  };
}

export function resolvedLinks(
  file: VaultFile,
  resolve: (target: string) => string | null,
): LinkRef[] {
  return file.links.map(({ raw, target, alias, heading, field }) => ({
    raw,
    target,
    alias,
    heading,
    field,
    resolved: resolve(target),
  }));
}
