import { describe, expect, it } from "vite-plus/test";

import { linkKey, parseWikilinks, slugOf } from "../src/wikilinks.ts";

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
