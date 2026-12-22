import { mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { expectOk, git, openFixture, PRIVATE, PUBLIC, TOKEN } from "./helpers.ts";

import type { OpsFixture } from "./helpers.ts";

let fixture: OpsFixture;

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(async () => fixture.cleanup());

const document = (name: string) => ({ name, category: "inbox", content: `# ${name}\n` });

it("gives the owner a free name when a hidden file has it, and refuses one they can see", async () => {
  const first = await fixture.ops.createDocument(document("Diary"), PUBLIC);
  expect(expectOk(first).path).toBe("documents/inbox/diary-2.md");
  expect(await fixture.read("documents/inbox/diary-2.md")).toBe("# Diary\n");

  for (const [name, visibility] of [
    ["Diary", PRIVATE],
    ["Diary 2", PUBLIC],
    ["Scratch", PUBLIC],
  ] as const) {
    const result = await fixture.ops.createDocument(document(name), visibility);
    expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
  }
});

it("never tells a client without private access whether a name is taken", async () => {
  await fixture.seed("documents/inbox/seen.md", "# Seen\n");

  // Hidden, visible and free names all get a suffix that says nothing.
  for (const [name, slug] of [
    ["Diary", "diary"],
    ["Scratch", "scratch"],
    ["Brand new", "brand-new"],
  ] as const) {
    const paths = [];

    for (let pass = 0; pass < 2; pass += 1)
      paths.push(expectOk(await fixture.ops.createDocument(document(name), TOKEN)).path);

    for (const path of paths)
      expect(path).toMatch(new RegExp(`^documents/inbox/${slug}-[0-9a-f]{6}\\.md$`));
    expect(new Set(paths).size).toBe(2);
  }
});

it("refuses a private category to a client without private access as one that does not exist", async () => {
  await fixture.seed("documents/inbox/seen.md", "# Seen\n");
  await fixture.seed("documents/marked/note.md", "---\nprivate: true\n---\n# Note\n");
  await fixture.seed("documents/covered/note.md", "# Note\n");
  await fixture.seed(
    ".brain/schema.json",
    JSON.stringify({ private: ["documents/covered", "documents/inbox/plan*"] }),
  );

  const create = (category: string, name = "New") =>
    fixture.ops.createDocument({ ...document(name), category }, TOKEN);

  const missing = await create("missing");
  expect(missing).toMatchObject({ ok: false, status: 403 });
  expect(JSON.stringify(missing)).not.toMatch(/private/i);

  for (const result of [
    await create("covered"),
    await create("marked"),
    await create("inbox", "Plan"),
  ])
    expect(result).toEqual(missing);
  expectOk(await create("inbox"));

  // The owner is told what to do, and may start a category.
  expect(
    await fixture.ops.createDocument({ ...document("New"), category: "covered" }, PUBLIC),
  ).toMatchObject({ error: { message: "Turn on Show private to create this document" } });
  expectOk(await fixture.ops.createDocument({ ...document("Other"), category: "missing" }, PUBLIC));
});

it("says why a document that does not parse is refused, instead of calling it private", async () => {
  const content = "---\ntitle: [unclosed\n---\n";
  const result = await fixture.ops.createDocument({ ...document("Broken"), content }, PUBLIC);
  expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
});

it("does not write through a folder that is a symlink", async () => {
  const outside = join(fixture.root, "../", `outside-${process.pid}-${Date.now()}`);
  await mkdir(outside);

  try {
    await writeFile(join(outside, "keep.md"), "keep");
    await rm(join(fixture.root, "recipes"), { recursive: true });
    await symlink(outside, join(fixture.root, "recipes"));
    await symlink(outside, join(fixture.root, "documents"));
    await fixture.seed(
      ".brain/schema.json",
      JSON.stringify({ collections: { recipes: { fields: { title: {} } } } }),
    );
    await git(fixture.root, ["add", "-A"]);
    await git(fixture.root, ["commit", "-m", "external: symlinks"]);
    const head = await fixture.head();

    const results = [
      await fixture.ops.createItem({ collection: "recipes", fields: { title: "Soup" } }, PRIVATE),
      await fixture.ops.createDocument(document("Leak"), PRIVATE),
    ];

    for (const result of results)
      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
    expect(await readdir(outside)).toEqual(["keep.md"]);
    expect(await readFile(join(outside, "keep.md"), "utf8")).toBe("keep");
    expect(await fixture.head()).toBe(head);
    expect(await fixture.status()).toBe("");
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});
