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
