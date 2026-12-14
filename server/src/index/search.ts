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
      this.snippets.set(
        path,
        publicItem ? [publicItem.title, publicItem.slug, text].join(" ") : "",
      );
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
        const lower = text.toLowerCase();

        const alias = item.aliases?.find((name) =>
          name.toLowerCase().includes(query.trim().toLowerCase()),
        );

        const positions = result.terms
          .map((term) => lower.indexOf(term))
          .filter((position) => position >= 0);

        const start = Math.max(0, (positions.length ? Math.min(...positions) : 0) - 45);

        return [
          {
            path: item.path,
            slug: item.slug,
            title: item.title,
            collection: item.collection,
            snippet: alias ? `Alias: ${alias}` : text.slice(start, start + 140),
            score: result.score,
          },
        ];
      })
      .slice(0, limit);
  }
}
