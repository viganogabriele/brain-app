import type { CollectionModel, ScanResult } from "../../src/vault/types.ts";
import { describe, expect, it } from "vite-plus/test";

import { parseBrainSchema } from "../../src/schema/brain-schema.ts";
import type { BrainSchema } from "../../src/schema/brain-schema.ts";
import { buildVaultModel } from "../../src/schema/model.ts";
import { exampleSchemaText, fixtureFile, fixtureScan } from "./fixtures.ts";

const scan = fixtureScan();
const parsed = parseBrainSchema(exampleSchemaText());
const model = buildVaultModel(scan, parsed.schema, parsed.error);

function collection(name: string): CollectionModel {
  const found = model.collections.find((entry) => entry.name === name);

  if (!found) {
    throw new Error(`Missing collection ${name}`);
  }

  return found;
}

function title(path: string): string {
  const file = scan.items.find((item) => item.path === path);

  if (!file) {
    throw new Error(`Missing file ${path}`);
  }

  return model.titleOf(file);
}

function synthetic(contents: Record<string, string>, schema: BrainSchema | null = null) {
  const files = Object.entries(contents).map(([path, content]) => fixtureFile(path, content));

  const input: ScanResult = {
    items: files.filter((file) => !file.isTemplate),
    templates: files.filter((file) => file.isTemplate),
  };

  return buildVaultModel(input, schema, null);
}

describe("example vault model", () => {
  it("finds and orders collections, reserves explicit colours, and maps direct members", () => {
    expect(model.collections.map((entry) => entry.name)).toEqual([
      "tasks",
      "contacts",
      "gatherings",
      "books",
      "recipes",
    ]);
    expect(model.collections.map((entry) => entry.color)).toEqual([
      "blue",
      "teal",
      "violet",
      "pink",
      "amber",
    ]);
    expect(model.collections.map((entry) => [entry.label, entry.icon])).toEqual([
      ["Tasks", "folder"],
      ["Contacts", "users"],
      ["Gatherings", "calendar-days"],
      ["Books", "book-open"],
      ["Recipes", "folder"],
    ]);
    expect(model.collections.map((entry) => [entry.folder, entry.template])).toEqual([
      ["tasks", "tasks/_template.md"],
      ["contacts", "contacts/_template.md"],
      ["gatherings", "gatherings/_template.md"],
      ["reading/books", "reading/books/template.md"],
      ["recipes", "recipes/_template.md"],
    ]);
    expect(model.collectionOf("contacts/sam-oduya.md")).toBe("contacts");
    expect(model.collectionOf("reading/books/small-machines.md")).toBe("books");
    expect(model.collectionOf("contacts/nested/note.md")).toBeNull();
    expect(model.collectionOf("notes/about.md")).toBeNull();
    expect(model.collectionOf("journal/diary.md")).toBeNull();
    expect(model.collectionOf("index.md")).toBeNull();
    expect(collection("recipes").declared).toBe(false);
    expect(collection("contacts").declared).toBe(true);
  });

  it("infers types and applies field declarations in order", () => {
    for (const [name, field, type] of [
      ["recipes", "servings", "number"],
      ["recipes", "vegetarian", "boolean"],
      ["recipes", "source", "link"],
      ["recipes", "tags", "list"],
      ["recipes", "nutrition", "text"],
      ["gatherings", "attendance", "number"],
      ["books", "rating", "number"],
      ["contacts", "met", "text"],
    ]) {
      expect(collection(name ?? "").fields.find((entry) => entry.name === field)?.type).toBe(type);
    }

    expect(collection("contacts").fields.map((field) => field.name)).toEqual([
      "name",
      "last_seen",
      "private",
      "role",
      "company",
      "met",
      "tags",
    ]);
    expect(collection("contacts").fields.find((field) => field.name === "last_seen")).toEqual({
      name: "last_seen",
      type: "date",
      values: null,
      required: false,
      staleAfterDays: 60,
      agenda: false,
      declared: true,
    });
    expect(collection("contacts").fields.find((field) => field.name === "name")).toMatchObject({
      required: true,
      declared: true,
    });
    expect(collection("gatherings").fields.find((field) => field.name === "kind")).toMatchObject({
      type: "enum",
      values: ["meetup", "workshop", "conference"],
      agenda: false,
    });
  });

  it("computes titles, summaries, views, the done field and check command", () => {
    expect(collection("contacts").titleField).toBe("name");
    expect(collection("books").titleField).toBe("title");
    expect(collection("recipes").titleField).toBeNull();
    expect(collection("tasks").titleField).toBe("title");
    expect(title("contacts/sam-oduya.md")).toBe("Sam oduya");
    expect(title("contacts/marta-quiroga.md")).toBe("Marta Quiroga");
    expect(title("notes/about.md")).toBe("About Ada");
    expect(title("notes/scratch.md")).toBe("Scratch");
    expect(collection("contacts").summary).toEqual(["role", "company"]);
    expect(collection("recipes").summary).toEqual(["servings", "source"]);
    expect(collection("tasks").summary).toEqual(["due", "related"]);
    expect(collection("books").views).toEqual([
      { type: "board", groupBy: "status" },
      { type: "table", sort: null },
    ]);
    expect(collection("gatherings").views).toEqual([
      { type: "table", sort: "-date" },
      { type: "calendar", field: "date" },
    ]);
    expect(collection("tasks").doneField).toBe("done");
    expect(model.check).toBe("python3 tools/check.py");
    expect(model.schemaError).toBeNull();
  });

  it("still finds the five collections with inference alone", () => {
    const inferred = buildVaultModel(scan, null, "Invalid schema");

    expect(inferred.collections.map((entry) => entry.name)).toEqual([
      "books",
      "contacts",
      "gatherings",
      "recipes",
      "tasks",
    ]);
    expect(inferred.collections.every((entry) => !entry.declared)).toBe(true);
    expect(inferred.check).toBeNull();
    expect(inferred.schemaError).toBe("Invalid schema");
    expect(inferred.rules).toEqual({ ignore: [], private: [], readonly: [] });
  });
});

describe("model inference edge cases", () => {
  it("requires a strict majority of valid non-empty mappings and excludes the root", () => {
    const inferred = synthetic({
      "root.md": "---\nvalue: yes\n---\n",
      "half/a.md": "---\nvalue: yes\n---\n",
      "half/b.md": "# Plain",
      "invalid/a.md": "---\nvalue: [\n---\n",
      "empty/a.md": "---\n{}\n---\n",
      "valid/a.md": "---\nvalue: yes\n---\n",
      "valid/b.md": "---\nvalue: no\n---\n",
      "valid/c.md": "# Plain",
      "only-template/_draft.md": "---\nvalue: yes\n---\n",
    });

    expect(inferred.collections.map((entry) => entry.name)).toEqual(["only-template", "valid"]);
    expect(inferred.collections[0]?.template).toBeNull();
  });

  it("names clashing folders by path and preserves empty declarations", () => {
    const inferred = synthetic(
      {
        "z/reading-list/a.md": "---\nkey: 1\n---\n",
        "a/reading-list/a.md": "---\nkey: 1\n---\n",
      },
      {
        collections: { vacant: { folder: "missing", done: "absent", color: "invalid" } },
        order: ["unknown", "vacant", "vacant"],
      },
    );

    expect(inferred.collections.map((entry) => entry.name)).toEqual([
      "vacant",
      "reading-list",
      "z-reading-list",
    ]);
    expect(inferred.collections[0]).toMatchObject({
      folder: "missing",
      declared: true,
      fields: [],
      titleField: null,
      doneField: null,
      template: null,
      views: [{ type: "table", sort: null }],
    });
    expect(inferred.collections[1]?.label).toBe("Reading list");
  });

  it("uses templates for field order and only boolean, number and list fallback types", () => {
    const inferred = synthetic(
      {
        "sample/template.md": "---\nsecondary: 3\n---\n",
        "sample/_template.md":
          "---\nflag: false\namount: 0\nlist: []\nwhen: 2026-01-01\nreference: '[[sample]]'\nactual: false\n---\n",
        "sample/z.md": "---\nactual: 3\nlater: yes\n---\n",
        "sample/a.md": "---\nfirst: yes\n---\n",
      },
      { collections: { sample: { fields: { declared: {}, actual: {} } } } },
    );

    const entry = inferred.collections[0];

    expect(entry?.template).toBe("sample/_template.md");
    expect(entry?.fields.map((field) => [field.name, field.type])).toEqual([
      ["declared", "text"],
      ["actual", "number"],
      ["flag", "boolean"],
      ["amount", "number"],
      ["list", "list"],
      ["when", "text"],
      ["reference", "text"],
      ["first", "text"],
      ["later", "text"],
    ]);
  });

  it("validates view fields, limits board cardinality, and chooses agenda dates", () => {
    const contents = Object.fromEntries(
      Array.from({ length: 9 }, (_, index) => [
        `sample/${index}.md`,
        `---\ncategory: value-${index}\nwhen: 2026-01-01\nother: 2026-02-02\n---\n`,
      ]),
    );

    const inferred = synthetic(contents, {
      collections: {
        sample: {
          fields: { when: { agenda: false }, category: { type: "enum", values: [] } },
          views: [
            { type: "board", group_by: "missing" },
            { type: "table", sort: "missing" },
            { type: "calendar", field: "category" },
            { type: "calendar" },
            { type: "board", group_by: "category" },
          ],
        },
      },
    });

    expect(inferred.collections[0]?.views).toEqual([
      { type: "calendar", field: "other" },
      { type: "board", groupBy: "category" },
    ]);
    expect(
      synthetic(contents, {
        collections: { sample: { views: [{ type: "board", group_by: "category" }] } },
      }).collections[0]?.views,
    ).toEqual([{ type: "table", sort: null }]);
    delete contents["sample/8.md"];
    expect(
      synthetic(contents, {
        collections: { sample: { views: [{ type: "board", group_by: "category" }] } },
      }).collections[0]?.views,
    ).toEqual([{ type: "board", groupBy: "category" }]);
  });

  it("excludes raw-only and empty fields from default summaries and caps declared summaries", () => {
    const contents = {
      "sample/a.md":
        "---\ncaption: Named\ntitle: Fallback\nraw:\n  nested: true\nempty:\nflag: true\ndone: false\nfirst: 0\nsecond: word\nthird: extra\n---\n",
    };

    const inferred = synthetic(contents, {
      collections: { sample: { title: "caption", done: "done" } },
    });

    expect(inferred.collections[0]?.summary).toEqual(["title", "first"]);
    expect(inferred.titleOf(fixtureFile("sample/a.md", contents["sample/a.md"]))).toBe("Named");
    expect(
      synthetic(contents, {
        collections: { sample: { summary: ["first", "second", "third", "flag"] } },
      }).collections[0]?.summary,
    ).toEqual(["first", "second", "third"]);
  });

  it("falls through title fields and ignores headings inside code fences", () => {
    const inferred = synthetic({}, { collections: { sample: { title: "caption" } } });

    expect(
      inferred.titleOf(
        fixtureFile("sample/a.md", "---\ncaption:\ntitle: Fallback\n---\n# Heading"),
      ),
    ).toBe("Fallback");
    expect(inferred.titleOf(fixtureFile("sample/a.md", "---\nname: Named\n---\n# Heading"))).toBe(
      "Named",
    );
    expect(inferred.titleOf(fixtureFile("sample/a.md", "```md\n# Code\n```\n# Heading"))).toBe(
      "Heading",
    );
    expect(inferred.titleOf(fixtureFile("sample/a.md", "## Smaller"))).toBe("A");
  });

  it("reads a slug as plain words when the file names no title", () => {
    const inferred = synthetic({});
    const named = (slug: string) => inferred.titleOf(fixtureFile(`sample/${slug}.md`, "Text."));

    expect(named("spring-meetup-2026")).toBe("Spring meetup 2026");
    expect(named("reading_list")).toBe("Reading list");
    expect(named("assembly-2026-10")).toBe("Assembly 2026-10");
    expect(named("2026-10-05")).toBe("2026-10-05");
    expect(named("README")).toBe("README");
  });

  it("cycles default palette colours after exhaustion", () => {
    const declarations = Object.fromEntries(
      Array.from({ length: 8 }, (_, index) => [`collection-${index}`, {}]),
    );

    const inferred = synthetic({}, { collections: declarations });

    expect(inferred.collections.map((entry) => entry.color)).toEqual([
      "teal",
      "blue",
      "violet",
      "pink",
      "amber",
      "lime",
      "teal",
      "blue",
    ]);
  });
});
