import type { Collection, PaletteColor } from "@brain/shared";

import { useMeta } from "./queries.ts";

export const collectionDotClass: Record<PaletteColor, string> = {
  teal: "bg-collection-teal",
  blue: "bg-collection-blue",
  violet: "bg-collection-violet",
  pink: "bg-collection-pink",
  amber: "bg-collection-amber",
  lime: "bg-collection-lime",
  white: "bg-collection-white",
};

export const collectionTextClass: Record<PaletteColor, string> = {
  teal: "text-collection-teal",
  blue: "text-collection-blue",
  violet: "text-collection-violet",
  pink: "text-collection-pink",
  amber: "text-collection-amber",
  lime: "text-collection-lime",
  white: "text-collection-white",
};

export function useCollection(name: string | null): Collection | undefined {
  return useMeta().data?.collections.find((collection) => collection.name === name);
}

/** What a folder's name says about its contents, for vaults whose schema names no icon. */
const ICON_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(people|persons?|contacts?|friends|network|persone|contatti)$/, "users"],
  [/^(events?|gatherings|meetings|calendar|trips|eventi|incontri)$/, "calendar-days"],
  [/^(ideas?|drafts|idee|bozze)$/, "lightbulb"],
  [/^(posts?|writing|articles?|newsletter|articoli)$/, "megaphone"],
  [/^(projects?|work|progetti|lavoro)$/, "briefcase"],
  [/^(orgs?|organi[sz]ations?|compan(?:y|ies)|partners?|clients?|aziende)$/, "building-2"],
  [/^(books?|reading|library|libri|letture)$/, "book-open"],
  [/^(journal|diary|diario)$/, "notebook-pen"],
  [/^(courses?|exams?|study|corsi|esami)$/, "graduation-cap"],
  [/^(places?|travels?|luoghi|viaggi)$/, "compass"],
];

/** The icon the schema names, else one that fits the collection's name, else a folder. */
export function collectionIcon(collection: Pick<Collection, "icon" | "name">): string {
  if (collection.icon !== "folder") return collection.icon;

  const name = collection.name.toLowerCase().split("/").at(-1) ?? "";

  return ICON_WORDS.find(([words]) => words.test(name))?.[1] ?? collection.icon;
}
