import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import type { FieldValue, WritableValue } from "@brain/shared";

import { parseFrontmatter } from "../../src/vault/frontmatter.ts";
import { createItemContent, isPlaceholder } from "../../src/writer/create-item.ts";
import { setField } from "../../src/writer/set-field.ts";
import { slugify } from "../../src/writer/slug.ts";

const root = join(import.meta.dirname, "../../../examples/vault");

const templates = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter(
    (path) =>
      path.endsWith(".md") && (basename(path).startsWith("_") || basename(path) === "template.md"),
  )
  .toSorted();

describe("isPlaceholder", () => {
  const cases: [FieldValue, boolean][] = [
    ["YYYY", true],
    ["YYYY-MM", true],
    ["YYYY-MM-DD", true],
    ["draft|ready", true],
    ["|", true],
    ["[[slug|alias]]", true],
    ["YYYY-MM-DD extra", false],
    [" YYYY", false],
    ["YYYY\n", false],
    ["2026-10-20", false],
    ["word", false],
    ["", false],
    [null, false],
    [true, false],
    [2026, false],
    [["YYYY"], false],
    [{ raw: "YYYY" }, false],
  ];

  it.each(cases)("recognizes %j as %s", (value, expected) => {
    expect(isPlaceholder(value)).toBe(expected);
  });
});

describe("createItemContent", () => {
  it.each(templates)("fills %s and keeps its body", (path) => {
    const template = readFileSync(join(root, path), "utf8");
    const before = parseFrontmatter(template);
    const firstKey = before.entries[0]?.key;

    expect(firstKey).toBeDefined();

    if (!firstKey) {
      throw new Error("Template has no fields");
    }

    const fields = {
      [firstKey]: "New item",
      writer_extra: ["[[one]]", "[[two]]"],
    } satisfies Record<string, WritableValue>;

    const result = createItemContent(template, fields, ["unused"]);

    expect(result.ok).toBe(true);

    if (!result.ok) {
      throw new Error(result.refusal.message);
    }

    const after = parseFrontmatter(result.content);

    expect(after.ok).toBe(true);
    expect(Buffer.from(result.content.slice(after.block.end))).toEqual(
      Buffer.from(template.slice(before.block.end)),
    );
    expect(after.fields).toMatchObject(fields);
    expect(after.fields).not.toHaveProperty("unused");

    for (const [key, value] of Object.entries(before.fields)) {
      if (!Object.hasOwn(fields, key)) {
        expect(after.fields[key]).toEqual(isPlaceholder(value) ? null : value);
      }
    }
  });

  it("blanks unprovided placeholders and preserves all other template bytes", () => {
    const template =
      "\uFEFF---\r\nyear: YYYY # year\r\nmonth: YYYY-MM\r\nday: YYYY-MM-DD\r\nchoice: draft|ready\r\nkeep: 'quoted'\r\n---\r\n\r\n# 東京 🍞";

    const result = createItemContent(template, { month: "2026-10", extra: true }, []);

    expect(result).toEqual({
      ok: true,
      content:
        "\uFEFF---\r\nyear: # year\r\nmonth: 2026-10\r\nday:\r\nchoice:\r\nkeep: 'quoted'\r\nextra: true\r\n---\r\n\r\n# 東京 🍞",
    });
  });

  it("creates declared empty fields before given fields in input order", () => {
    const result = createItemContent(
      null,
      { title: "New: item", done: false, links: ["[[one]]"] },
      ["title", "empty", "count"],
    );

    expect(result).toEqual({
      ok: true,
      content: '---\nempty:\ncount:\ntitle: "New: item"\ndone: false\nlinks:\n  - "[[one]]"\n---\n',
    });

    if (!result.ok) {
      throw new Error(result.refusal.message);
    }

    expect(parseFrontmatter(result.content).fields).toEqual({
      empty: null,
      count: null,
      title: "New: item",
      done: false,
      links: ["[[one]]"],
    });
  });

  it("creates a readable empty file with no supplied or declared fields", () => {
    expect(createItemContent(null, {}, [])).toEqual({ ok: true, content: "---\n---\n" });
    expect(createItemContent("", {}, [])).toEqual({ ok: true, content: "" });
  });

  it("keeps a template without frontmatter exactly behind a new block", () => {
    expect(createItemContent("# Body\n", { title: "word" }, [])).toEqual({
      ok: true,
      content: "---\ntitle: word\n---\n# Body\n",
    });
  });

  it("propagates nested-key refusals", () => {
    const template = "---\nvalue:\n  nested: original\n---\nbody";

    expect(createItemContent(template, { value: "changed" }, [])).toEqual(
      setField(template, "value", "changed"),
    );
    expect(createItemContent(template, { value: "changed" }, [])).toMatchObject({
      ok: false,
      refusal: { code: "readonly" },
    });
  });

  it("refuses an invalid template even with no fields", () => {
    const template = "---\nvalue: [unclosed\n---\nbody";

    expect(createItemContent(template, {}, [])).toEqual(setField(template, "value", null));
  });

  it("propagates invalid field and declared-field refusals", () => {
    expect(createItemContent(null, { "bad key": true }, [])).toMatchObject({
      ok: false,
      refusal: { code: "invalid" },
    });
    expect(createItemContent(null, {}, ["bad key"])).toMatchObject({
      ok: false,
      refusal: { code: "invalid" },
    });
    expect(createItemContent(null, { value: Infinity }, [])).toMatchObject({
      ok: false,
      refusal: { code: "invalid" },
    });
  });
});

describe("slugify", () => {
  it.each([
    ["Caffè déjà vu", "caffe-deja-vu"],
    ["Ünïcödé", "unicode"],
    ["🍞 🎉 東京", ""],
    ["  A...B___C / D!!! ", "a-b-c-d"],
    ["Hello WORLD 123", "hello-world-123"],
    ["ＡＢＣ １２３", "abc-123"],
    ["", ""],
    ["a".repeat(100), "a".repeat(80)],
    [`${"a".repeat(60)} ${"b".repeat(39)}`, "a".repeat(60)],
    [`${"a".repeat(80)} ${"b".repeat(19)}`, "a".repeat(80)],
  ])("turns %j into %s", (title, expected) => {
    expect(slugify(title)).toBe(expected);
  });
});
