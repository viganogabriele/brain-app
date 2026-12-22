import type { Collection, Fields, Wikilink } from "@brain/shared";

/**
 * Server-internal contracts between the vault reader (`vault/`), schema inference (`schema/`) and the
 * index (`index/`). Owned by the lead: slices implement against these and do not change them.
 */

/** Half-open range `[start, end)` of character offsets into `VaultFile.content`. */
export interface Range {
  start: number;
  end: number;
}

/** One top-level key of the frontmatter block, with the exact text it occupies. */
export interface FrontmatterEntry {
  key: string;
  /**
   * All lines of the key: `key: value` plus any continuation lines (list items, nested mappings, block
   * scalars), each with its line ending. Comment-only lines and blank lines that follow belong to no key.
   */
  range: Range;
  /** 0-based line numbers `[first, last + 1)` in the file. */
  lines: Range;
}

export interface ParsedFrontmatter {
  /** The file starts with a `---` line (after an optional BOM). */
  present: boolean;
  /** The block is closed by a `---` line and is a YAML mapping. */
  ok: boolean;
  /** Why the block could not be read, when `present && !ok`. */
  error: string | null;
  /** Flat values; nested values as `{ raw }`. Empty when `!ok`. */
  fields: Fields;
  /** Top-level keys in file order. Empty when `!ok`. */
  entries: FrontmatterEntry[];
  /** The whole block including both `---` lines and the closing line's ending. `{0,0}` when absent. */
  block: Range;
  /** Offset where the closing `---` line starts (new keys are inserted here). -1 when not closed. */
  closeStart: number;
  /** Line ending used by the file's first line. */
  eol: "\n" | "\r\n";
}

export interface FileLink extends Wikilink {
  /** Frontmatter key the link was found in; null for the body. */
  field: string | null;
}

export interface VaultFile {
  /** Vault-relative POSIX path, e.g. `reading/books/the-quiet-garden.md`. */
  path: string;
  slug: string;
  /** Exact file content as read (UTF-8; BOM and line endings preserved). */
  content: string;
  /** sha256 hex of the file bytes. */
  hash: string;
  frontmatter: ParsedFrontmatter;
  /** Content after the frontmatter block (the whole content when there is none). */
  body: string;
  /** Links in frontmatter values and in the body (code spans and fences excluded). */
  links: FileLink[];
  /** `private: true` in the frontmatter, a frontmatter that does not parse, or a `private` glob. */
  isPrivate: boolean;
  /** Matched by a `readonly` glob. */
  isReadonly: boolean;
  /** Named `_*.md` or `template.md`: a template, not an item. */
  isTemplate: boolean;
  /** Last modification time, ms since epoch. */
  mtimeMs: number;
}

/** Globs from `.brain/schema.json` (picomatch syntax, vault-relative POSIX paths, `dot: true`). */
export interface VaultRules {
  ignore: string[];
  private: string[];
  readonly: string[];
}

export interface ScanResult {
  /** Items: every non-ignored, non-template `.md` file, sorted by path. */
  items: VaultFile[];
  /** Template files, sorted by path. */
  templates: VaultFile[];
}

/** A collection as inference produces it; the index adds the privacy-dependent `count`. */
export type CollectionModel = Omit<Collection, "count">;

/** What schema inference (`schema/`) hands to the index. */
export interface VaultModel {
  /** In navigation order: schema `order` first, then the rest alphabetically. */
  collections: CollectionModel[];
  /** Name of the collection an item belongs to, or null for a note. */
  collectionOf: (path: string) => string | null;
  /** Title rule of SPEC §2.1, using the collection's title field when it has one. */
  titleOf: (file: VaultFile) => string;
  rules: VaultRules;
  /** The schema's `check` command, if any. */
  check: string | null;
  /** Why `.brain/schema.json` was ignored (unreadable JSON or invalid shape); null when fine or absent. */
  schemaError: string | null;
}
