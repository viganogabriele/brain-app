import MiniSearch from "minisearch";
import type { FieldValue, ItemSummary, SearchResult } from "@brain/shared";
import type { VaultFile } from "../vault/types.ts";

function isRaw(value: FieldValue): value is { raw: string } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fieldText(value: FieldValue): string {
  if (value === null) return "";

  if (Array.isArray(value))
    return value.map((scalar) => (scalar === null ? "" : String(scalar))).join(" ");

  return isRaw(value) ? value.raw : String(value);
}

function textOf(item: ItemSummary, file: VaultFile): string {
  return [...Object.values(item.fields).map(fieldText), file.body]
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Only the start of a very long text is searched for a match to show. */
const WINDOW = 100_000;

/**
 * The words a reader sees: no heading marks, emphasis, brackets or link targets. Every pattern must stay
 * linear: a bracket class leaves out the bracket it starts with, and line starts do not run across lines.
 */
function plainText(text: string): string {
  return text
    .replace(/!?\[\[(?:[^[\]|]*\|)?([^[\]|]*)\]\]/g, (_, name: string) =>
      (name.split("/").at(-1) ?? name).replace(/\.md$/i, "").replace(/[-_]+/g, " "),
    )
    .replace(/!?\[([^[\]]*)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+\.)(?:[ \t]+|$)/gm, "")
    .replace(/[*`]+|~~/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** What a result shows under its title: the text of the page first, then its fields. */
function snippetOf(item: ItemSummary, file: VaultFile): string {
  const body = plainText(file.body.slice(0, WINDOW));
  const opening = body.startsWith(item.title) ? body.slice(item.title.length).trim() : body;

  return [opening, plainText(Object.values(item.fields).map(fieldText).join(" ").slice(0, WINDOW))]
    .filter(Boolean)
    .join(" ");
}

/** About 140 characters around the first match, starting on a whole word. */
function excerpt(text: string, terms: string[]): string {
  const lower = text.toLowerCase();

  const positions = terms.flatMap((term) => {
    const position = lower.indexOf(term);

    return position < 0 ? [] : [position];
  });

  const from = (positions.length ? Math.min(...positions) : 0) - 24;

  if (from <= 0) return text.slice(0, 140);
  const start = text.indexOf(" ", from) + 1;

  return `… ${text.slice(start, start + 140)}`;
}

export class VaultSearch {
  private readonly index = new MiniSearch({
    fields: ["title", "slug", "text", "privateTitle", "privateSlug", "privateText"],
    idField: "path",
    searchOptions: {
      prefix: true,
      fuzzy: 0.2,
      boost: { title: 3, privateTitle: 3, slug: 2, privateSlug: 2 },
    },
  });
  private readonly snippets = new Map<string, string>();
  constructor(
    full: Map<string, ItemSummary>,
    visible: Map<string, ItemSummary>,
    files: Map<string, VaultFile>,
    publicFiles: Map<string, VaultFile>,
  ) {
    for (const [path, item] of full) {
      const file = files.get(path);
      const publicItem = visible.get(path);
      const publicFile = publicFiles.get(path);

      if (!file) continue;
      const text = publicItem && publicFile ? textOf(publicItem, publicFile) : "";
      this.snippets.set(path, publicItem && publicFile ? snippetOf(publicItem, publicFile) : "");
      this.index.add({
        path,
        title: [publicItem?.title, ...(publicItem?.aliases ?? [])].join(" "),
        slug: publicItem?.slug ?? "",
        text,
        privateTitle: [
          item.title === publicItem?.title ? "" : item.title,
          ...(item.aliases ?? []).filter((alias) => !publicItem?.aliases?.includes(alias)),
        ].join(" "),
        privateSlug: publicItem ? "" : item.slug,
        privateText: textOf(item, file) === text ? "" : textOf(item, file),
      });
    }
  }
  search(
    query: string,
    limit: number,
    items: Map<string, ItemSummary>,
    includePrivate: boolean,
  ): SearchResult[] {
    if (!query.trim() || limit <= 0) return [];

    return this.index
      .search(query, {
        fields: includePrivate
          ? ["title", "slug", "text", "privateTitle", "privateSlug", "privateText"]
          : ["title", "slug", "text"],
      })
      .flatMap((result) => {
        const item = items.get(String(result.id));

        if (!item) return [];
        const text = this.snippets.get(item.path) ?? "";

        const alias = item.aliases?.find((name) =>
          name.toLowerCase().includes(query.trim().toLowerCase()),
        );

        return [
          {
            path: item.path,
            slug: item.slug,
            title: item.title,
            collection: item.collection,
            snippet: alias ? `Alias: ${alias}` : excerpt(text, result.terms),
            score: result.score,
          },
        ];
      })
      .slice(0, limit);
  }
}
