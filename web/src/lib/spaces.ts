import type { Collection, Dashboard, YamlValue } from "@brain/shared";
import { useMemo } from "react";
import { z } from "zod";

import { useDashboards } from "./cockpit.tsx";
import { useMeta } from "./queries.ts";

const Name = z.string().catch("");
const Names = z.array(z.string()).catch([]);

/** Widgets that look across the vault: naming a collection there does not make it the space's own. */
const ACROSS = new Set(["graph", "resurface", "stat"]);

/** How much a space is about a collection: a widget that shows it counts more than one that mentions it. */
function weight(space: Dashboard, collection: string): number {
  if (space.meta.collections)
    return space.meta.collections.includes(collection) ? Number.POSITIVE_INFINITY : 0;

  let total = 0;

  for (const block of space.blocks) {
    if (block.kind !== "widget" || ACROSS.has(block.type)) continue;

    const { collection: shown, collections: mentioned }: Record<string, YamlValue | undefined> =
      block.options;

    if (Name.parse(shown) === collection) total += 3;

    if (Names.parse(mentioned).includes(collection)) total += 1;
  }

  return total;
}

/**
 * Which space each collection belongs to: the one that names it in its `collections:` frontmatter, else
 * the one whose widgets show it most (the first in the sidebar on a tie). A collection has at most one
 * space, so every page has one place in the navigation. The home page owns nothing: it is about today.
 */
export function assignCollections(
  dashboards: Dashboard[],
  collections: Collection[],
): Map<string, Dashboard> {
  const owners = new Map<string, Dashboard>();

  for (const collection of collections) {
    if (collection.doneField) continue;
    let best = 0;

    for (const space of dashboards.slice(1)) {
      const score = weight(space, collection.name);

      if (score <= best) continue;
      best = score;
      owners.set(collection.name, space);
    }
  }

  return owners;
}

export interface Space {
  dashboard: Dashboard;
  collections: Collection[];
}

/** The spaces with their collections, and the collections no space has claimed. */
export function useSpaces(): { spaces: Space[]; loose: Collection[]; pending: boolean } {
  const { dashboards, pending } = useDashboards();
  const collections = useMeta().data?.collections;

  return useMemo(() => {
    const shown = (collections ?? []).filter((collection) => !collection.doneField);
    const owners = assignCollections(dashboards, shown);

    return {
      pending,
      spaces: dashboards.slice(1).map((dashboard) => ({
        dashboard,
        collections: shown.filter((collection) => owners.get(collection.name) === dashboard),
      })),
      loose: shown.filter((collection) => !owners.has(collection.name)),
    };
  }, [dashboards, collections, pending]);
}

/** The space a collection belongs to, with everything else in it. */
export function useSpaceOf(collection: string | null | undefined): Space | undefined {
  return useSpaces().spaces.find((space) =>
    space.collections.some((entry) => entry.name === collection),
  );
}
