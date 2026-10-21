import { createLinkResolver } from "@brain/shared";
import type { LinkRef } from "@brain/shared";
import type { VaultFile } from "../vault/types.ts";

export function linkResolver(files: VaultFile[]): (target: string) => string | null {
  const resolve = createLinkResolver(files, (file) => file.path);

  return (target) => resolve(target)?.path ?? null;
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
