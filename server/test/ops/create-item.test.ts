import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { expectOk, git, openFixture, PUBLIC } from "./helpers.ts";

import type { OpsFixture } from "./helpers.ts";

let fixture: OpsFixture;

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(async () => fixture.cleanup());

async function expectNothingChanged(head: string, files: string[]) {
  expect(await fixture.head()).toBe(head);
  expect(await fixture.status()).toBe("");
  expect(await readdir(join(fixture.root, "tasks"))).toEqual(files);
}

describe("createItem", () => {
  it("creates a file from the collection's template as one commit", async () => {
    const commits = await fixture.commitCount();

    const result = expectOk(
      await fixture.ops.createItem(
        { collection: "tasks", fields: { title: "Water the plants", due: "2026-11-02" } },
        PUBLIC,
      ),
    );

    const path = "tasks/water-the-plants.md";
    expect(result).toEqual({
      commit: await fixture.head(),
      path,
      hash: await fixture.hash(path),
    });
    expect(await fixture.read(path)).toBe(
      "---\ntitle: Water the plants\ndue: 2026-11-02\ndone: false\nrelated: []\n---\n",
    );
    expect(await fixture.commitCount()).toBe(commits + 1);
    expect(await git(fixture.root, ["log", "-1", "--format=%B"])).toBe(
      `app: createItem ${path}\n\n`,
    );
    expect(await git(fixture.root, ["show", "--name-only", "--format=", "HEAD"])).toBe(`${path}\n`);
    expect(await fixture.status()).toBe("");
    expect(fixture.index.items("tasks", PUBLIC)?.map((item) => item.path)).toContain(path);
    expect(fixture.index.item(path, PUBLIC)?.hash).toBe(result.hash);
  });

  it("blanks the template's placeholders that the request does not fill", async () => {
    expectOk(
      await fixture.ops.createItem(
        { collection: "contacts", fields: { name: "Ada Quill" } },
        PUBLIC,
      ),
    );

    expect(await fixture.read("contacts/ada-quill.md")).toBe(
      "---\nname: Ada Quill\nrole:\ncompany:\nmet:\nlast_seen:\ntags: []\nprivate: false\n---\n\n## How we know each other\n",
    );
  });

  it("keeps the placeholders it is given a value for and accepts any template name", async () => {
    expectOk(
      await fixture.ops.createItem(
        {
          collection: "books",
          fields: { title: "Tiny Orchards", status: "reading", author: "Mei Lund" },
        },
        PUBLIC,
      ),
    );

    expect(await fixture.read("reading/books/tiny-orchards.md")).toBe(
      "---\ntitle: Tiny Orchards\nauthor: Mei Lund\nstatus: reading\nrating:\nfinished:\n---\n",
    );
    expect(fixture.index.items("books", PUBLIC)?.map((item) => item.slug)).toContain(
      "tiny-orchards",
    );
  });

  it("uses the title field the collection names, and `title` when it names none", async () => {
    expectOk(
      await fixture.ops.createItem(
        {
          collection: "gatherings",
          fields: { title: "Spring fair", date: "2026-12-01" },
        },
        PUBLIC,
      ),
    );

    expect(await fixture.read("gatherings/spring-fair.md")).toBe(
      "---\ndate: 2026-12-01\nkind: meetup\nplace:\nrelated: []\ntitle: Spring fair\n---\n",
    );
  });

  it("without a template starts from the collection's declared fields, empty", async () => {
    await fixture.seed(
      ".brain/schema.json",
      JSON.stringify({
        collections: {
          snippets: {
            fields: {
              title: { required: true },
              stage: { type: "enum", values: ["raw", "done"] },
              notes: {},
            },
          },
        },
      }),
    );
    await fixture.seed("snippets/first.md", "---\ntitle: First\nstage: raw\n---\n");

    expectOk(
      await fixture.ops.createItem(
        { collection: "snippets", fields: { title: "Fresh one" } },
        PUBLIC,
      ),
    );

    expect(await fixture.read("snippets/fresh-one.md")).toBe(
      "---\nstage:\nnotes:\ntitle: Fresh one\n---\n",
    );
    expect(await fixture.status()).toBe("");
  });

  it("slugifies the title to lowercase ASCII with hyphens", async () => {
    const result = expectOk(
      await fixture.ops.createItem(
        { collection: "tasks", fields: { title: "  Pay the Électricité bill!  " } },
        PUBLIC,
      ),
    );

    expect(result.path).toBe("tasks/pay-the-electricite-bill.md");
  });

  describe("refusals leave no commit, no file and a clean clone", () => {
    it("an unknown collection", async () => {
      const head = await fixture.head();
      const files = await readdir(join(fixture.root, "tasks"));

      const result = await fixture.ops.createItem(
        { collection: "nowhere", fields: { title: "X" } },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 404, error: { code: "not-found" } });
      await expectNothingChanged(head, files);
    });

    for (const [name, title] of [
      ["an empty title", ""],
      ["a blank title", "   "],
      ["a title with nothing a slug can keep", "!!! ???"],
      ["a title that is not text", 12],
      ["a missing title", undefined],
    ] as const) {
      it(name, async () => {
        const head = await fixture.head();
        const files = await readdir(join(fixture.root, "tasks"));

        const result = await fixture.ops.createItem(
          { collection: "tasks", fields: title === undefined ? { due: "2026-11-02" } : { title } },
          PUBLIC,
        );

        expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
        await expectNothingChanged(head, files);
      });
    }

    it("a slug used by an item in the same collection", async () => {
      const head = await fixture.head();
      const files = await readdir(join(fixture.root, "contacts"));

      const result = await fixture.ops.createItem(
        { collection: "contacts", fields: { name: "Marta Quiroga" } },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
      expect(!result.ok && result.error.message).toMatch(/marta-quiroga/);
      expect(await fixture.head()).toBe(head);
      expect(await readdir(join(fixture.root, "contacts"))).toEqual(files);
      expect(await fixture.status()).toBe("");
    });

    it("a slug used by an item in another collection or a note", async () => {
      const head = await fixture.head();
      const files = await readdir(join(fixture.root, "tasks"));

      const result = await fixture.ops.createItem(
        { collection: "tasks", fields: { title: "Sourdough" } },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
      await expectNothingChanged(head, files);
    });

    it("a slug that only differs by case", async () => {
      await fixture.seed("notes/Mixed-Case.md", "A note.\n");
      const head = await fixture.head();
      const files = await readdir(join(fixture.root, "tasks"));

      const result = await fixture.ops.createItem(
        { collection: "tasks", fields: { title: "mixed case" } },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
      await expectNothingChanged(head, files);
    });

    it("a slug used by a template", async () => {
      const head = await fixture.head();
      const files = await readdir(join(fixture.root, "reading/books"));

      const result = await fixture.ops.createItem(
        { collection: "books", fields: { title: "Template", status: "want" } },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
      expect(await fixture.head()).toBe(head);
      expect(await readdir(join(fixture.root, "reading/books"))).toEqual(files);
      expect(await fixture.status()).toBe("");
    });

    it("a slug used by a file the index does not list", async () => {
      await fixture.seed("tools/helper.md", "Ignored by the schema.\n");
      const head = await fixture.head();

      const result = await fixture.ops.createItem(
        { collection: "tasks", fields: { title: "Helper" } },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422 });
      expect(await fixture.head()).toBe(head);
    });

    it("a missing required field, naming it", async () => {
      const head = await fixture.head();
      const files = await readdir(join(fixture.root, "gatherings"));

      const result = await fixture.ops.createItem(
        { collection: "gatherings", fields: { title: "Spring fair" } },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
      expect(!result.ok && result.error.message).toMatch(/date/);
      expect(await fixture.head()).toBe(head);
      expect(await readdir(join(fixture.root, "gatherings"))).toEqual(files);
      expect(await fixture.status()).toBe("");
    });

    it("a destination covered by a readonly folder rule", async () => {
      await fixture.seed(".brain/schema.json", JSON.stringify({ readonly: ["tasks/**"] }));
      const head = await fixture.head();
      const files = await readdir(join(fixture.root, "tasks"));

      const result = await fixture.ops.createItem(
        { collection: "tasks", fields: { title: "Protected task" } },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 403, error: { code: "readonly" } });
      await expectNothingChanged(head, files);
    });

    it("an enum value outside the list", async () => {
      const head = await fixture.head();

      const result = await fixture.ops.createItem(
        {
          collection: "gatherings",
          fields: { title: "Spring fair", date: "2026-12-01", kind: "party" },
        },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422 });
      expect(!result.ok && result.error.message).toMatch(
        /"party" is not one of meetup, workshop, conference/,
      );
      expect(await fixture.head()).toBe(head);
      expect(await fixture.status()).toBe("");
    });

    it("a field value the writer cannot represent", async () => {
      const head = await fixture.head();

      const result = await fixture.ops.createItem(
        { collection: "tasks", fields: { title: "Fine", "bad key": "x" } },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422 });
      expect(await fixture.head()).toBe(head);
      expect(await fixture.status()).toBe("");
    });
  });
});
