/**
 * Wikilinks (SPEC §2.2): `[[slug]]`, `[[slug|alias]]`, `[[slug#heading]]`, `[[path/to/file]]`, and the
 * combinations (`[[path/to/file#heading|alias]]`). Shared so the server's index and the web renderer agree
 * on what a link is.
 */
export interface Wikilink {
  /** The link as written, brackets included. */
  raw: string;
  /** Slug or vault path, trimmed, without a trailing `.md`. */
  target: string;
  heading: string | null;
  alias: string | null;
  /** Offset of `[[` in the text. */
  index: number;
}

const WIKILINK = /\[\[([^[\]|#\n]+)(?:#([^[\]|\n]*))?(?:\|([^[\]\n]*))?\]\]/g;

/** A line that opens or closes a fenced code block (CommonMark §4.5). */
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/gm;

const INLINE_CODE = /`[^`\n]*`/g;

function blank(match: string): string {
  return match.replace(/[^\n]/g, " ");
}

/**
 * Blanks fenced code blocks. Only a line of the same character, at least as long as the opening one and
 * with nothing after it, closes a block; one that is never closed runs to the end.
 */
function maskFences(text: string): string {
  let result = "";
  let cursor = 0;
  let open: { mark: string; start: number } | null = null;

  for (const match of text.matchAll(FENCE_LINE)) {
    const mark = match[1] ?? "";
    const info = match[2] ?? "";

    if (open === null) {
      if (mark.startsWith("~") || !info.includes("`")) open = { mark, start: match.index };
    } else if (mark.startsWith(open.mark) && info.trim() === "") {
      const end = match.index + match[0].length;
      result += text.slice(cursor, open.start) + blank(text.slice(open.start, end));
      cursor = end;
      open = null;
    }
  }

  return open === null
    ? result + text.slice(cursor)
    : result + text.slice(cursor, open.start) + blank(text.slice(open.start));
}

/** Replaces fenced code blocks and inline code spans with spaces, keeping offsets and line breaks. */
export function maskCode(text: string): string {
  return maskFences(text).replace(INLINE_CODE, blank);
}

function emptyToNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";

  return trimmed === "" ? null : trimmed;
}

/** Every wikilink in `text`, in order. Links inside code (fenced or inline) are skipped unless asked for. */
export function parseWikilinks(text: string, options: { code?: boolean } = {}): Wikilink[] {
  const masked = options.code ? text : maskCode(text);
  const links: Wikilink[] = [];

  for (const match of masked.matchAll(WIKILINK)) {
    const target = (match[1] ?? "").trim().replace(/\.md$/i, "");

    if (target === "") {
      continue;
    }

    links.push({
      raw: text.slice(match.index, match.index + match[0].length),
      target,
      heading: emptyToNull(match[2]),
      alias: emptyToNull(match[3]),
      index: match.index,
    });
  }

  return links;
}

/**
 * The lookup key of a link target: lowercase, no `.md`, no leading `./` or `/`. A key containing `/` is
 * matched against vault paths (without `.md`); otherwise against slugs. Matching is case-insensitive.
 */
export function linkKey(target: string): string {
  return target
    .trim()
    .replace(/\.md$/i, "")
    .replace(/^\.?\//, "")
    .toLowerCase();
}

/** The slug of a vault path: the filename without `.md`. */
export function slugOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);

  return name.replace(/\.md$/i, "");
}

/** Ambiguous slugs resolve to the first vault path, identically on server and client. */
export function createLinkResolver<T>(
  items: readonly T[],
  pathOf: (item: T) => string,
): (target: string) => T | null {
  const paths = new Map<string, T>();
  const slugs = new Map<string, T>();

  for (const item of items.toSorted((a, b) =>
    pathOf(a) < pathOf(b) ? -1 : pathOf(a) > pathOf(b) ? 1 : 0,
  )) {
    const path = pathOf(item);
    paths.set(linkKey(path), item);
    const slug = linkKey(slugOf(path));

    if (!slugs.has(slug)) slugs.set(slug, item);
  }

  return (target) => {
    const key = linkKey(target);

    return (key.includes("/") ? paths : slugs).get(key) ?? null;
  };
}
