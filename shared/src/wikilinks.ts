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

const FENCE = /^(?:```|~~~)[^\n]*\n[\s\S]*?(?:^(?:```|~~~)[^\n]*$|(?![\s\S]))/gm;

const INLINE_CODE = /`[^`\n]*`/g;

function blank(match: string): string {
  return match.replace(/[^\n]/g, " ");
}

/** Replaces fenced code blocks and inline code spans with spaces, keeping offsets and line breaks. */
export function maskCode(text: string): string {
  return text.replace(FENCE, blank).replace(INLINE_CODE, blank);
}

function emptyToNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";

  return trimmed === "" ? null : trimmed;
}

/** Every wikilink in `text`, in order. Links inside code (fenced or inline) are skipped. */
export function parseWikilinks(text: string): Wikilink[] {
  const masked = maskCode(text);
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
