import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { compileRules } from "../../src/vault/globs.ts";
import { toVaultFile } from "../../src/vault/read-file.ts";

const root = join(import.meta.dirname, "../../../examples/vault");
const rules = compileRules({ ignore: [], private: [], readonly: [] });

function links(path: string) {
  return toVaultFile(path, readFileSync(join(root, path)), 0, rules).links;
}

describe("extractLinks", () => {
  it("reads slug and alias links, with frontmatter links first", () => {
    expect(links("contacts/marta-quiroga.md")).toMatchObject([
      { target: "river-city-meetup-2026", alias: null, field: "met", index: 0 },
      { target: "river-city-meetup-2026", field: null },
      { target: "the-quiet-garden", alias: "a book", field: null },
      { target: "plan-a-reading-group", field: null },
    ]);
  });

  it("reads headings and vault paths", () => {
    expect(links("contacts/lena-okafor.md")).toMatchObject([
      { target: "harbour-conf-2025", heading: "Talks", field: null },
    ]);
    expect(links("journal/garden.md")).toMatchObject([
      { target: "notes/garden-plan", field: null },
      { target: "garden-plan", alias: "the plan", field: null },
    ]);
    expect(links("contacts/tomas-ekberg.md")).toMatchObject([
      { target: "bread-workshop-2026", field: null },
      { target: "gatherings/harbour-conf-2025", field: null },
    ]);
  });

  it("labels list items and source values with the field", () => {
    expect(links("gatherings/bread-workshop-2026.md")).toMatchObject([
      { target: "tomas-ekberg", field: "related", index: 0 },
      { target: "jonas-weber", field: "related", index: 0 },
      { target: "sourdough", field: null },
    ]);
    expect(links("recipes/lentil-soup.md")).toMatchObject([
      { target: "sam-oduya", field: "source", index: 0 },
    ]);
  });

  it("finds nested raw links and keeps indices relative to each string", () => {
    const content = [
      "---",
      'text: "prefix [[one]]"',
      'list: [null, 12, false, "also [[two]]"]',
      "nested:",
      '  child: "[[three]]"',
      "---",
      "body [[four]]",
    ].join("\n");

    const file = toVaultFile("a.md", Buffer.from(content), 0, rules);

    expect(file.links).toMatchObject([
      { target: "one", field: "text", index: 7 },
      { target: "two", field: "list", index: 5 },
      { target: "three", field: "nested", index: 10 },
      { target: "four", field: null, index: 5 },
    ]);
  });

  it("skips inline and fenced code in values and body", () => {
    const content = [
      "---",
      'text: "`[[hidden]]` [[visible]]"',
      "---",
      "`[[inline]]`",
      "```md",
      "[[fenced]]",
      "```",
      "~~~",
      "[[also-fenced]]",
      "~~~",
      "[[body]]",
    ].join("\n");

    expect(
      toVaultFile("a.md", Buffer.from(content), 0, rules).links.map((link) => link.target),
    ).toEqual(["visible", "body"]);
  });
});
