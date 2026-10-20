import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";
import { parseDocument } from "yaml";
import { z } from "zod";

import { parseFrontmatter } from "../../src/vault/frontmatter.ts";
import { compileRules } from "../../src/vault/globs.ts";
import { toVaultFile } from "../../src/vault/read-file.ts";

const root = join(import.meta.dirname, "../../../examples/vault");

const paths = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".md"))
  .toSorted();

const rules = compileRules({ ignore: [], private: [], readonly: [] });

function read(path: string) {
  return toVaultFile(path, readFileSync(join(root, path)), 0, rules);
}

describe("frontmatter source ranges", () => {
  it.each(paths)("preserves source and values in %s", (path) => {
    const { content, frontmatter, body } = read(path);

    expect(content.slice(0, frontmatter.block.end) + body).toBe(content);

    if (!frontmatter.ok) {
      expect(frontmatter.fields).toEqual({});
      expect(frontmatter.entries).toEqual([]);

      return;
    }

    let previousEnd = frontmatter.block.start;
    const texts: string[] = [];

    for (const entry of frontmatter.entries) {
      const text = content.slice(entry.range.start, entry.range.end);

      expect(text.startsWith(`${entry.key}:`)).toBe(true);
      expect(entry.range.start).toBeGreaterThanOrEqual(previousEnd);
      expect(entry.range.start).toBeGreaterThan(frontmatter.block.start);
      expect(entry.range.end).toBeLessThanOrEqual(frontmatter.closeStart);
      expect(entry.range.end).toBeGreaterThan(entry.range.start);
      expect(content.split("\n").slice(entry.lines.start, entry.lines.end).join("\n") + "\n").toBe(
        text,
      );
      previousEnd = entry.range.end;
      texts.push(text);
    }

    const document = parseDocument(texts.join(""), { schema: "core", version: "1.2" });

    expect(document.errors).toEqual([]);

    const values = z.record(z.string(), z.unknown()).parse(document.toJS());

    for (const [key, value] of Object.entries(frontmatter.fields)) {
      if (!z.object({ raw: z.string() }).safeParse(value).success) {
        expect(values[key]).toEqual(value);
      }
    }
  });

  it("reads quoting, empty values, numbers, booleans and partial dates", () => {
    expect(read("contacts/lena-okafor.md").frontmatter.fields).toMatchObject({
      name: "Lena Okafor",
      role: "Designer: product and brand",
      company: null,
      met: 2024,
      last_seen: "2026-02",
      private: false,
    });
    expect(read("contacts/tomas-ekberg.md").frontmatter.fields).toMatchObject({
      met: "2025-03",
      last_seen: "2026-05-02",
      tags: [],
    });
    expect(read("contacts/marta-quiroga.md").frontmatter.fields.last_seen).toBe("2026-10-14");
  });

  it("includes CRLF in entry and block ranges", () => {
    const file = read("notes/garden-plan.md");

    expect(file.frontmatter.eol).toBe("\r\n");
    expect(file.frontmatter.entries).toEqual([
      { key: "title", range: { start: 5, end: 25 }, lines: { start: 1, end: 2 } },
      { key: "season", range: { start: 25, end: 50 }, lines: { start: 2, end: 3 } },
      { key: "beds", range: { start: 50, end: 59 }, lines: { start: 3, end: 4 } },
    ]);
    expect(file.frontmatter.block).toEqual({ start: 0, end: 64 });
    expect(file.frontmatter.closeStart).toBe(59);
    expect(file.body.startsWith("\r\n# Garden plan")).toBe(true);
  });

  it("keeps unicode, a flow list and a body without a final newline", () => {
    const file = read("notes/scratch.md");

    expect(file.frontmatter.fields.tags).toEqual(["quick", "unsorted"]);
    expect(file.body).toContain("caffè, naïve, 東京, emoji 🍞.");
    expect(file.content.endsWith("\n")).toBe(false);
  });

  it("keeps nested values as their exact source lines", () => {
    expect(read("recipes/lentil-soup.md").frontmatter.fields.nutrition).toEqual({
      raw: "  kcal: 420\n  protein: 24\n",
    });
    expect(parseFrontmatter("---\nvalue: [{a: 1}, [b]] # note\n---").fields.value).toEqual({
      raw: "[{a: 1}, [b]] # note\n",
    });
  });

  it("distinguishes absent, broken and unclosed frontmatter", () => {
    expect(read("notes/about.md").frontmatter).toMatchObject({
      present: false,
      ok: false,
      error: null,
      block: { start: 0, end: 0 },
      closeStart: -1,
    });

    const broken = read("notes/broken-frontmatter.md");

    expect(broken.frontmatter).toMatchObject({ present: true, ok: false });
    expect(broken.frontmatter.error).toBeTruthy();
    expect(broken.body).toBe("\nFrontmatter that does not parse, on purpose.\n");

    const content = "---\ntitle: unclosed\nbody";
    const unclosed = toVaultFile("a.md", Buffer.from(content), 0, rules);

    expect(unclosed.frontmatter).toMatchObject({ present: true, ok: false, closeStart: -1 });
    expect(unclosed.frontmatter.error).toBeTruthy();
    expect(unclosed.body).toBe(content);
  });

  it("counts BOM as one character and uses character offsets for unicode", () => {
    const content = "\uFEFF---  \r\ntitle: \"東京 🍞: café\"\r\nlabel: 'a: b'\r\n---";
    const parsed = parseFrontmatter(content);

    expect(parsed.ok).toBe(true);
    expect(parsed.fields).toEqual({ title: "東京 🍞: café", label: "a: b" });
    expect(parsed.block).toEqual({ start: 0, end: content.length });
    expect(parsed.closeStart).toBe(content.length - 3);
    expect(parsed.entries).toEqual([
      { key: "title", range: { start: 8, end: 30 }, lines: { start: 1, end: 2 } },
      { key: "label", range: { start: 30, end: 45 }, lines: { start: 2, end: 3 } },
    ]);
    expect(parsed.eol).toBe("\r\n");
  });

  it.each(["---\n---", "---\n---\nbody", "---\n# comment\n\n---\n"])(
    "accepts empty frontmatter: %j",
    (content) => {
      expect(parseFrontmatter(content)).toMatchObject({
        present: true,
        ok: true,
        error: null,
        entries: [],
        fields: {},
      });
    },
  );

  it("includes unindented list items and internal blank lines", () => {
    const content = "---\ntags:\n- a\n\n- b\n\n# keep\nnext: true\n\n---\n";
    const parsed = parseFrontmatter(content);

    expect(parsed.fields).toEqual({ tags: ["a", "b"], next: true });
    expect(
      parsed.entries.map((entry) => content.slice(entry.range.start, entry.range.end)),
    ).toEqual(["tags:\n- a\n\n- b\n", "next: true\n"]);
    expect(parsed.entries.map((entry) => entry.lines)).toEqual([
      { start: 1, end: 5 },
      { start: 7, end: 8 },
    ]);
  });

  it.each(["a: 1\na: 2\n", "- a\n- b\n", "plain text\n", "null\n"])(
    "rejects duplicate keys and non-mapping documents: %j",
    (block) => {
      const parsed = parseFrontmatter(`---\n${block}---\nbody`);

      expect(parsed.present).toBe(true);
      expect(parsed.ok).toBe(false);
      expect(parsed.error).toBeTruthy();
      expect(parsed.entries).toEqual([]);
      expect(parsed.fields).toEqual({});
    },
  );

  it("leaves column-zero comments and trailing blank lines outside entry ranges", () => {
    const content =
      "---\na: [one, two] # inline\n\n# separate\nb:\n  nested: yes\n\n  more: no\n\n---\nbody";

    const parsed = parseFrontmatter(content);

    expect(parsed.ok).toBe(true);
    expect(parsed.fields).toEqual({
      a: ["one", "two"],
      b: { raw: "  nested: yes\n\n  more: no\n" },
    });
    expect(
      parsed.entries.map((entry) => content.slice(entry.range.start, entry.range.end)),
    ).toEqual(["a: [one, two] # inline\n", "b:\n  nested: yes\n\n  more: no\n"]);
  });

  it("includes indented multiline strings and block scalars in their key ranges", () => {
    const content =
      '---\nquoted: "first\n  second"\ntext: |\n  line one\n\n  line two\n\nafter: end\n---';

    const parsed = parseFrontmatter(content);

    expect(parsed.ok).toBe(true);
    expect(parsed.fields).toEqual({
      quoted: "first second",
      text: "line one\n\nline two\n",
      after: "end",
    });
    expect(
      parsed.entries.map((entry) => content.slice(entry.range.start, entry.range.end)),
    ).toEqual([
      'quoted: "first\n  second"\n',
      "text: |\n  line one\n\n  line two\n",
      "after: end\n",
    ]);
  });

  it("refuses values that cannot fit in a safe contiguous entry range", () => {
    const parsed = parseFrontmatter(
      "---\nvalue:\n  first: one\n# separate\n  second: two\n---\nbody",
    );

    expect(parsed.ok).toBe(false);
    expect(parsed.error).toBe("Frontmatter value extends beyond its key's lines");
    expect(parsed.entries).toEqual([]);
    expect(parsed.fields).toEqual({});
    expect(parsed.closeStart).toBeGreaterThan(0);
  });
});
