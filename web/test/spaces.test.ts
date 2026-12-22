import { CollectionSchema, parseDashboard, serializeDashboard } from "@brain/shared";
import { expect, it } from "vite-plus/test";

import { assignCollections } from "../src/lib/spaces.ts";
import { metaFixture } from "./fixtures.ts";

const [base] = metaFixture.collections;

const named = (name: string, doneField: string | null = null) =>
  CollectionSchema.parse({ ...base, name, doneField });

const widget = (yaml: string) => `\`\`\`widget\n${yaml}\n\`\`\`\n`;

const page = (name: string, order: number, body: string, extra = "") =>
  parseDashboard(
    `.brain/dashboards/${name}.md`,
    `---\ntitle: ${name}\norder: ${order}\n${extra}---\n\n${body}`,
  );

const owners = (dashboards: ReturnType<typeof page>[], names: string[]) =>
  Object.fromEntries(
    [
      ...assignCollections(dashboards, [
        ...names.map((name) => named(name)),
        named("todo", "done"),
      ]),
    ].map(([name, space]) => [name, space.name]),
  );

const home = page("home", 0, widget("type: collection\ncollection: books"));

it("gives a collection to the space whose widgets show it, never to the home page", () => {
  const reading = page("reading", 10, widget("type: collection\ncollection: books"));

  const across = page(
    "across",
    5,
    widget("type: graph\ncollections:\n  - books") +
      widget("type: agenda\ncollections:\n  - books\n  - plants"),
  );

  expect(owners([home, across, reading], ["books", "plants", "recipes"])).toEqual({
    books: "reading",
    plants: "across",
  });
});

it("follows the frontmatter when a space names its collections, and keeps it on rewrite", () => {
  const reading = page("reading", 10, widget("type: collection\ncollection: books"));
  const chosen = page("chosen", 20, "", "collections:\n  - books\n");

  const none = page(
    "none",
    30,
    widget("type: collection\ncollection: plants"),
    "collections: []\n",
  );

  expect(owners([home, reading, chosen, none], ["books", "plants"])).toEqual({ books: "chosen" });
  expect(serializeDashboard(chosen)).toContain("collections:\n  - books");
  expect(parseDashboard(none.path, serializeDashboard(none)).meta.collections).toEqual([]);
  expect(serializeDashboard(reading)).not.toContain("collections:");
});
