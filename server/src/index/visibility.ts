import { linkKey, parseWikilinks, slugOf } from "@brain/shared";
import type { FieldValue } from "@brain/shared";
import { extractLinks } from "../vault/links.ts";
import { hasPrivateLines, stripPrivateLines } from "../vault/privacy.ts";
import type { VaultFile } from "../vault/types.ts";
import { linkResolver } from "./links.ts";

/** Shown when nothing of a title may be read. */
export const HIDDEN_TITLE = "Hidden title";

function isString(value: FieldValue): value is string {
  return typeof value === "string";
}

export function isRaw(value: FieldValue): value is { raw: string } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Replaces links to private files, and to `hiddenPaths`, with their alias or "…". `isUnresolved` says which
 * other links point to nothing: they are replaced as well, so that the two cannot be told apart.
 */
export function publicRedactor(
  files: VaultFile[],
  hiddenPaths: string[] = [],
  resolve = linkResolver(files.filter((file) => !file.isTemplate)),
  isUnresolved: (target: string) => boolean = () => false,
): (text: string) => string {
  const hidden = new Set(files.flatMap((file) => (file.isPrivate ? [file.path] : [])));
  const deletedPaths = new Set(hiddenPaths.map(linkKey));
  const deletedSlugs = new Set(hiddenPaths.map((path) => linkKey(slugOf(path))));

  const redactLinks = (text: string, code: boolean) => {
    let result = "";
    let cursor = 0;

    for (const link of parseWikilinks(text, { code })) {
      const path = resolve(link.target);
      const key = linkKey(link.target);

      const isHidden =
        path !== null
          ? hidden.has(path)
          : (key.includes("/") ? deletedPaths : deletedSlugs).has(key) || isUnresolved(link.target);

      if (!isHidden) continue;
      result += text.slice(cursor, link.index) + (link.alias ?? "…");
      cursor = link.index + link.raw.length;
    }

    return result + text.slice(cursor);
  };

  // A name is no less private inside code. The two readings can see different links in the same text (code
  // may start inside a link), so both are redacted.
  return (text) => redactLinks(redactLinks(text, false), true);
}

export function publicFile(file: VaultFile, redact: (text: string) => string): VaultFile {
  const hidden = new Set(
    file.frontmatter.entries.flatMap((entry) =>
      hasPrivateLines(file.content.slice(entry.range.start, entry.range.end)) ? [entry.key] : [],
    ),
  );

  const valueOf = (value: FieldValue): FieldValue => {
    if (isString(value)) return redact(stripPrivateLines(value));

    if (Array.isArray(value))
      return value.map((scalar) => (isString(scalar) ? redact(stripPrivateLines(scalar)) : scalar));

    if (isRaw(value)) return { raw: redact(stripPrivateLines(value.raw)) };

    return value;
  };

  const fields = Object.fromEntries(
    Object.entries(file.frontmatter.fields).flatMap(([key, value]) =>
      hidden.has(key) ? [] : [[key, valueOf(value)]],
    ),
  );

  const frontmatter = {
    ...file.frontmatter,
    fields,
    entries: file.frontmatter.entries.filter((entry) => !hidden.has(entry.key)),
    error: file.frontmatter.error
      ? hasPrivateLines(file.content)
        ? "Invalid frontmatter"
        : redact(file.frontmatter.error)
      : null,
  };

  const body = redact(stripPrivateLines(file.body));
  const content = redact(stripPrivateLines(file.content));

  const linkFields = Object.fromEntries(
    Object.entries(file.frontmatter.fields).flatMap(([key, value]) =>
      hidden.has(key) ? [] : [[key, value]],
    ),
  );

  const links = extractLinks(
    { ...frontmatter, fields: linkFields },
    stripPrivateLines(file.body),
  ).map((link) =>
    redact(link.raw) !== link.raw
      ? { ...link, raw: "[[]]", target: "", alias: null, heading: null }
      : {
          ...link,
          raw: redact(link.raw),
          alias: link.alias === null ? null : redact(link.alias),
          heading: link.heading === null ? null : redact(link.heading),
        },
  );

  return { ...file, content, body, frontmatter, links };
}
