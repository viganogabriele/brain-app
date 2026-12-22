import { describe, expect, it } from "vite-plus/test";

import { linkKey, parseWikilinks, slugOf } from "../src/wikilinks.ts";

const targets = (text: string) => parseWikilinks(text).map((link) => link.target);

describe("parseWikilinks", () => {
  it("reads the four link forms", () => {
    const text = "[[a]] [[b|Bee]] [[c#Part two]] [[dir/sub/d]] [[dir/e.md#H|Alias]]";

    expect(parseWikilinks(text)).toEqual([
      { raw: "[[a]]", target: "a", heading: null, alias: null, index: 0 },
      { raw: "[[b|Bee]]", target: "b", heading: null, alias: "Bee", index: 6 },
      { raw: "[[c#Part two]]", target: "c", heading: "Part two", alias: null, index: 16 },
      { raw: "[[dir/sub/d]]", target: "dir/sub/d", heading: null, alias: null, index: 31 },
      { raw: "[[dir/e.md#H|Alias]]", target: "dir/e", heading: "H", alias: "Alias", index: 45 },
    ]);
  });

  it("skips links in inline code and fenced blocks", () => {
    const text = "see `[[not-a-link]]`\n```\n[[nor-this]]\n```\nbut [[this]]";

    expect(parseWikilinks(text).map((link) => link.target)).toEqual(["this"]);
  });

  it("closes a fence only with the same mark, at least as long and with nothing after it", () => {
    expect(targets("```\n~~~\n[[in]]\n```\n[[out]]")).toEqual(["out"]);
    expect(targets("````\n```\n[[in]]\n````\n[[out]]")).toEqual(["out"]);
    expect(targets("~~~\n~~~ text\n[[in]]\n~~~~  \n[[out]]")).toEqual(["out"]);
    expect(targets("```ts\n```ts\n[[in]]\n```\r\n[[out]]")).toEqual(["out"]);
    expect(targets("  ```\n[[in]]\n   ```\n[[out]]")).toEqual(["out"]);
    expect(targets("``` a`b\n[[out]]")).toEqual(["out"]);
    expect(targets("```\n[[in]]\n``\n[[in-too]]")).toEqual([]);
  });

  it("finds links inside code when asked", () => {
    const text = "`[[a]]`\n```\n[[b]]\n```\n[[c]]";

    expect(parseWikilinks(text, { code: true }).map((link) => link.target)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("ignores empty and unclosed links", () => {
    expect(parseWikilinks("[[]] [[ ]] [[open and [[ok]]")).toHaveLength(1);
  });

  it("finds quoted links in frontmatter values", () => {
    expect(parseWikilinks('  - "[[marta-quiroga]]"')[0]?.target).toBe("marta-quiroga");
  });
});

describe("linkKey and slugOf", () => {
  it("normalises targets", () => {
    expect(linkKey(" Notes/Garden-Plan.md ")).toBe("notes/garden-plan");
    expect(linkKey("./x")).toBe("x");
  });

  it("takes the filename without .md", () => {
    expect(slugOf("reading/books/the-quiet-garden.md")).toBe("the-quiet-garden");
    expect(slugOf("index.md")).toBe("index");
  });
});
