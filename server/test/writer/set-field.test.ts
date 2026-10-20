import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import type { WritableValue } from "@brain/shared";

import { parseFrontmatter } from "../../src/vault/frontmatter.ts";
import { setField } from "../../src/writer/set-field.ts";

const root = join(import.meta.dirname, "../../../examples/vault");

function write(content: string, key: string, value: WritableValue): string {
  const outcome = setField(content, key, value);

  expect(outcome.ok).toBe(true);

  if (!outcome.ok) {
    throw new Error(outcome.refusal.message);
  }

  return outcome.content;
}

describe("setField", () => {
  it("keeps the trailing comment on a one-line replacement", () => {
    const content = readFileSync(join(root, "contacts/tomas-ekberg.md"), "utf8");

    expect(write(content, "tags", "design")).toBe(content.replace("tags: []", "tags: design"));
    expect(write(content, "tags", [])).toBe(content);
    expect(write(content, "tags", ["design"])).toBe(
      content.replace("tags: [] # filled in later\n", 'tags:\n  - "design"\n'),
    );
  });

  it.each([
    ['"a #b"   # keep  ', "value: changed   # keep  \n"],
    ["'it''s #quoted' # keep", "value: changed # keep\n"],
    ["it's plain # keep", "value: changed # keep\n"],
    ['["a #b", "c"] # keep', "value: changed # keep\n"],
    ["# empty", "value: changed # empty\n"],
    ['"a #b"', "value: changed\n"],
    ["abc#def", "value: changed\n"],
    ["| # keep", "value: changed # keep\n"],
  ])("recognizes only the YAML trailing comment in %s", (old, expected) => {
    expect(write(`---\nvalue: ${old}\n---`, "value", "changed")).toBe(`---\n${expected}---`);
  });

  it("uses CRLF and keeps every body byte", () => {
    const content = readFileSync(join(root, "notes/garden-plan.md"), "utf8");

    expect(write(content, "beds", [1, 2])).toBe(
      content.replace("beds: 3\r\n", "beds:\r\n  - 1\r\n  - 2\r\n"),
    );
    expect(write(content, "added", false)).toBe(
      content.replace("\r\n---\r\n", "\r\nadded: false\r\n---\r\n"),
    );
  });

  it("keeps a body with no trailing newline and replaces a flow list", () => {
    const content = readFileSync(join(root, "notes/scratch.md"), "utf8");
    const changed = write(content, "tags", ["one", "two"]);

    expect(changed).toBe(
      content.replace("tags: [quick, unsorted]\n", 'tags:\n  - "one"\n  - "two"\n'),
    );
    expect(changed.endsWith("\n")).toBe(false);
  });

  it("preserves the BOM, opening delimiter spacing, and closing delimiter without EOL", () => {
    const content = "\uFEFF---  \r\nvalue: \"東京 🍞\"\r\nother: 'keep'\r\n---";

    expect(write(content, "value", "caffè")).toBe(
      content.replace('value: "東京 🍞"', "value: caffè"),
    );
    expect(write(content, "added", "")).toBe(content.replace("\r\n---", "\r\nadded:\r\n---"));
  });

  it("replaces block lists by scalars and back without touching unowned comments or blanks", () => {
    const content = '---\nvalue:\n  - "one"\n  - "two"\n\n# keep\nother: \'original\'\n---\nbody';
    const changed = write(content, "value", "word");

    expect(changed).toBe(content.replace('value:\n  - "one"\n  - "two"\n', "value: word\n"));
    expect(write(changed, "value", ["one", "two"])).toBe(content);
  });

  it("writes empty strings as null, while list strings stay strings", () => {
    expect(write("---\nvalue: original\n---", "value", "")).toBe("---\nvalue:\n---");
    expect(parseFrontmatter(write("", "value", ["", null])).fields.value).toEqual(["", null]);
  });

  it("writes negative zero as JavaScript prints it", () => {
    expect(write("", "value", -0)).toBe("---\nvalue: 0\n---\n");
    expect(write("", "value", [-0, 1])).toBe("---\nvalue:\n  - 0\n  - 1\n---\n");
  });

  it.each(["", "body", "body\r\nnext", "\uFEFF# heading\nbody"])(
    "prepends to an absent block in %j",
    (content) => {
      const eol = content.includes("\r\n") ? "\r\n" : "\n";

      expect(write(content, "value", "word")).toBe(`---${eol}value: word${eol}---${eol}${content}`);
    },
  );

  it.each(["---\n---", "---\n# keep\n\n---\nbody"])("adds to an empty block %j", (content) => {
    const before = parseFrontmatter(content);

    expect(write(content, "value", true)).toBe(
      `${content.slice(0, before.closeStart)}value: true\n${content.slice(before.closeStart)}`,
    );
  });

  it("refuses nested values", () => {
    const content = readFileSync(join(root, "recipes/lentil-soup.md"), "utf8");

    expect(setField(content, "nutrition", 1)).toEqual({
      ok: false,
      refusal: { code: "readonly", message: "Nested values are edited through the chat" },
    });
  });

  it.each(["", "bad key", "1key", "a:b", "a\nother", "é", "-key"])("refuses the key %j", (key) => {
    expect(setField("", key, "word")).toMatchObject({ ok: false, refusal: { code: "invalid" } });
    expect(setField("", key, "word")).not.toHaveProperty("content");
  });

  it.each([NaN, Infinity, -Infinity, [1, Infinity]])("refuses non-finite values %j", (value) => {
    expect(setField("", "value", value)).toMatchObject({ ok: false, refusal: { code: "invalid" } });
  });

  it.each(["_field", "Field-2", "constructor", "__proto__", "toString"])(
    "round-trips the valid key %s",
    (key) => {
      expect(parseFrontmatter(write("", key, "word")).fields[key]).toBe("word");
    },
  );

  it("refuses an unparsable block with its parser error", () => {
    const content = readFileSync(join(root, "notes/broken-frontmatter.md"), "utf8");

    expect(setField(content, "title", "word")).toEqual({
      ok: false,
      refusal: {
        code: "invalid",
        message: `The frontmatter cannot be edited safely: ${parseFrontmatter(content).error}`,
      },
    });
  });

  it("refuses blocks that cannot be safely ranged", () => {
    const content = "---\nvalue:\n  first: one\n# separate\n  second: two\n---\nbody";

    expect(setField(content, "added", true)).toEqual({
      ok: false,
      refusal: {
        code: "invalid",
        message:
          "The frontmatter cannot be edited safely: Frontmatter value extends beyond its key's lines",
      },
    });
  });

  it("verifies the result and refuses edits that invalidate aliases", () => {
    const content = "---\nvalue: &original word\nother: *original\n---\nbody";

    expect(parseFrontmatter(content).ok).toBe(true);
    expect(setField(content, "value", "changed")).toEqual({
      ok: false,
      refusal: { code: "invalid", message: "Could not write value safely" },
    });
  });

  it("round-trips unusual Unicode through an absent block", () => {
    expect(parseFrontmatter(write("", "value", "\ud800")).fields.value).toBe("\ud800");
  });
});
