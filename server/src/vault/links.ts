import { parseWikilinks } from "@brain/shared";

import type { FieldValue } from "@brain/shared";

import type { FileLink, ParsedFrontmatter } from "./types.ts";

function isText(value: FieldValue | undefined): value is string {
  return typeof value === "string";
}

function isRaw(value: FieldValue | undefined): value is { raw: string } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function extractLinks(frontmatter: ParsedFrontmatter, body: string): FileLink[] {
  const links: FileLink[] = [];

  for (const entry of frontmatter.entries) {
    const value = frontmatter.fields[entry.key];
    const texts = Array.isArray(value) ? value : [value];

    for (const text of texts) {
      if (isText(text)) {
        links.push(...parseWikilinks(text).map((link) => ({ ...link, field: entry.key })));
      } else if (isRaw(text)) {
        links.push(...parseWikilinks(text.raw).map((link) => ({ ...link, field: entry.key })));
      }
    }
  }

  links.push(...parseWikilinks(body).map((link) => ({ ...link, field: null })));

  return links;
}
