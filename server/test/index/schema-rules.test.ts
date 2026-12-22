import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { openPrivatePaths } from "../../src/index/private-paths.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";

const SCHEMA = ".brain/schema.json";
const open = { includePrivate: false };
const full = { includePrivate: true };
const RULES = { private: ["journal"], readonly: ["locked.md"], ignore: ["tools/**"] };

let root: string;
let index: VaultIndex | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "brain-rules-"));

  for (const folder of [".brain", "journal", "tools"]) await mkdir(join(root, folder));
  await writeFile(join(root, SCHEMA), JSON.stringify(RULES));

  for (const path of ["journal/day.md", "locked.md", "open.md", "tools/readme.md"])
    await writeFile(join(root, path), `# ${path}\n`);
});

afterEach(async () => {
  index?.close();
  await rm(root, { recursive: true, force: true });
});

const start = async () => (index = await VaultIndex.open(root, { timezone: "UTC" }));

const schemaErrors = (at: VaultIndex) =>
  at.problems(open).flatMap((entry) => (entry.path === SCHEMA ? [entry.message] : []));

it("keeps the glob lists of a schema that is wrong elsewhere", async () => {
  await writeFile(join(root, SCHEMA), JSON.stringify({ ...RULES, order: "x" }));
  const at = await start();

  expect(at.notes(open).map((item) => item.path)).toEqual(["locked.md", "open.md"]);
  expect(at.item("locked.md", open)?.readonly).toBe(true);
  expect(at.item("open.md", open)?.readonly).toBe(false);
  expect(at.isPrivatePath("journal/new.md")).toBe(true);
  expect(schemaErrors(at)).toHaveLength(1);
});

it("keeps the last good rules while the schema cannot be parsed or read", async () => {
  const at = await start();

  await writeFile(join(root, SCHEMA), "{ broken");
  await at.refresh([]);
  expect(at.notes(open).map((item) => item.path)).toEqual(["locked.md", "open.md"]);
  expect(at.item("locked.md", open)?.readonly).toBe(true);
  expect(schemaErrors(at)).toHaveLength(1);

  await unlink(join(root, SCHEMA));
  await symlink("/dev/zero", join(root, SCHEMA));
  await at.refresh([]);
  expect(at.notes(open).map((item) => item.path)).toEqual(["locked.md", "open.md"]);
  expect(schemaErrors(at)).toEqual(["Could not read schema"]);

  await unlink(join(root, SCHEMA));
  await at.refresh([]);
  expect(at.notes(open).map((item) => item.path)).toEqual(["locked.md", "open.md"]);
  expect(schemaErrors(at)).toEqual([expect.stringContaining("The schema is missing")]);

  // The owner says that there are no rules any more.
  await writeFile(join(root, SCHEMA), "{}");
  await at.refresh([]);
  expect(at.notes(open)).toHaveLength(4);
  await unlink(join(root, SCHEMA));
  await at.refresh([]);
  expect(at.notes(open)).toHaveLength(4);
  expect(schemaErrors(at)).toEqual([]);
});

describe("a schema that is gone when the server starts", () => {
  let store: ReturnType<typeof openPrivatePaths>;

  beforeEach(() => {
    store = openPrivatePaths(":memory:");
  });

  afterEach(() => store.close());

  const restart = async () => {
    index?.close();
    index = await VaultIndex.open(root, { timezone: "UTC", privatePaths: store });

    return index;
  };

  it("locks every file when it had private globs, until it is back or emptied", async () => {
    await restart();
    const known = store.load();
    expect(known).toEqual(["journal/day.md"]);

    await unlink(join(root, SCHEMA));
    let at = await restart();
    expect(at.notes(open)).toEqual([]);
    expect(at.locked).toBe(true);
    expect(schemaErrors(at)).toEqual([
      expect.stringMatching(/^The schema is missing.*Every file is private/),
    ]);
    await at.refresh(["open.md"]);
    expect(at.notes(open)).toEqual([]);
    expect(store.load()).toEqual(known);

    await writeFile(join(root, SCHEMA), "{}");
    await at.refresh([]);
    expect(at.notes(open)).toHaveLength(4);
    await unlink(join(root, SCHEMA));
    at = await restart();
    expect(at.notes(open)).toHaveLength(4);
    expect(schemaErrors(at)).toEqual([]);
  });

  it("locks every file when private paths are stored and nobody knows why", async () => {
    await unlink(join(root, SCHEMA));
    const paths = { load: () => ["journal/day.md"], save: () => {}, hadRules: () => null };
    index = await VaultIndex.open(root, { timezone: "UTC", privatePaths: paths });
    expect(index.notes(open)).toEqual([]);
  });

  it("does not miss one in a vault that never had it, also with private notes", async () => {
    await unlink(join(root, SCHEMA));
    await writeFile(join(root, "open.md"), "---\nprivate: true\n---\n");
    await restart();
    const at = await restart();
    expect(store.load()).toEqual(["open.md"]);
    expect(at.notes(open)).toHaveLength(3);
    expect(schemaErrors(at)).toEqual([]);
  });
});

it.each(["{ broken", '{"private":"journal"}', "null"])(
  "starts with every file private and read-only when the schema is %s",
  async (text) => {
    await writeFile(join(root, SCHEMA), text);
    const at = await start();

    expect(at.notes(open)).toEqual([]);
    expect(at.notes(full).every((item) => item.private && item.readonly)).toBe(true);
    expect(at.isPrivatePath("anything.md")).toBe(true);
    expect(schemaErrors(at)).toEqual([expect.stringContaining("Every file is private")]);

    await writeFile(join(root, SCHEMA), JSON.stringify(RULES));
    await at.refresh([]);
    expect(at.notes(open).map((item) => item.path)).toEqual(["locked.md", "open.md"]);
    // Ignored files were indexed only because the rules were unknown: they are not private files gone.
    expect(at.isPrivatePath("tools/readme.md")).toBe(false);
    expect(at.redact("[[readme]] [[day]]")).toBe("[[readme]] …");
  },
);
