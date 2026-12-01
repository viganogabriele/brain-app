import type { Collection } from "./vault.ts";

import {
  joinFrontmatter,
  newWidget,
  serializeWidget,
  type WidgetLayout,
  type YamlRecord,
} from "./cockpit.ts";

/**
 * The home dashboard brain generates when `.brain/dashboards/` is empty. It is built from the vault's
 * structure only (collections, views, field types), never from collection names: the same rules give a
 * sensible page for any vault. Saving any change writes it to `.brain/dashboards/home.md`.
 */
export function defaultHomeSource(collections: Collection[]): string {
  const visible = collections.filter((collection) => !collection.doneField);
  const parts: string[] = [];

  const add = (type: string, options: YamlRecord = {}, layout: WidgetLayout = {}) => {
    parts.push(serializeWidget(newWidget(type, options, layout)));
  };

  add("hero", {}, { size: "full" });
  add("tasks", { show: "open", limit: 7 }, { size: "l", height: 2 });
  add("agenda", { days: 30, limit: 7 }, { size: "l", height: 2 });

  const stats = visible.toSorted((a, b) => b.count - a.count).slice(0, 4);

  if (stats.length > 0) {
    parts.push("## Pulse");

    for (const collection of stats) add("stat", { collection: collection.name }, { size: "s" });
  }

  const boards = visible.flatMap((collection) =>
    collection.views.flatMap((view) =>
      view.type === "board" ? [{ collection, field: view.groupBy }] : [],
    ),
  );

  const [firstBoard, ...otherBoards] = boards;

  if (firstBoard) {
    const values =
      firstBoard.collection.fields.find((field) => field.name === firstBoard.field)?.values ?? [];

    const first = values[0];

    add(
      "breakdown",
      { collection: firstBoard.collection.name, field: firstBoard.field },
      { size: "l" },
    );
    add(
      "collection",
      first
        ? {
            collection: firstBoard.collection.name,
            where: { [firstBoard.field]: first },
            display: "cards",
            limit: 6,
          }
        : { collection: firstBoard.collection.name, display: "cards", limit: 6 },
      {
        size: "l",
        height: 2,
        title: first ? `${capitalize(first)} ${firstBoard.collection.label.toLowerCase()}` : null,
      },
    );
  }

  for (const board of otherBoards.slice(0, 2)) {
    add("breakdown", { collection: board.collection.name, field: board.field }, { size: "l" });
  }

  const stale = visible.some((collection) =>
    collection.fields.some((field) => field.staleAfterDays !== null),
  );

  parts.push("## Memory");

  if (stale) add("stale", { limit: 5 }, { size: "m", height: 2 });

  add("resurface", { count: 3 }, { size: "m", height: 2 });
  add("graph", {}, { size: "m", height: 2 });
  add("activity", { days: 182 }, { size: "xl" });
  add(
    "ask",
    {
      prompts: [
        "What should I focus on today?",
        "Summarize what changed in the vault this week",
        "What is getting stale and deserves attention?",
      ],
    },
    { size: "s" },
  );

  return joinFrontmatter(
    { title: "Home", icon: "sparkles", description: "Everything at a glance", order: 0 },
    parts.join("\n\n"),
  );
}

function capitalize(value: string): string {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}
