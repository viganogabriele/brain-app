import { PRIVATE_LINE } from "@brain/shared";

import type { ParsedFrontmatter } from "./types.ts";

export function hasPrivateLines(text: string): boolean {
  return PRIVATE_LINE.test(text);
}

export function stripPrivateLines(text: string): string {
  return text.replace(/[^\n]*(?:\n|$)/g, (line) => (PRIVATE_LINE.test(line) ? "" : line));
}

/**
 * Whether a file's own frontmatter makes it private. A block that does not parse may have said so: it
 * counts as private until it is fixed. YAML 1.2 reads `yes` and `on` as text, but whoever writes them
 * means yes.
 */
export function isPrivateFrontmatter(
  frontmatter: Pick<ParsedFrontmatter, "present" | "ok" | "fields">,
): boolean {
  if (frontmatter.present && !frontmatter.ok) return true;

  return /^"?\s*(?:true|yes|on|1)\s*"?$/i.test(JSON.stringify(frontmatter.fields.private ?? null));
}
