import { expect, it } from "vite-plus/test";

import { excerptOf } from "../../src/index/excerpt.ts";

const none = () => null;

it("keeps the first words and drops headings, code, tables and Markdown marks", () => {
  const body = [
    "# Title",
    "",
    "```sh",
    "rm secret",
    "```",
    "| a | b |",
    "| - | - |",
    "",
    "- **First** thing, see [the site](https://example.com).",
    "<br>",
    "> quoted",
  ].join("\n");

  expect(excerptOf(body, none)).toBe("First thing, see the site. quoted");
});

const titleOf = (target: string) => (target === "known" ? "Known page" : null);

it("reads links as their alias or the title they point to", () => {
  expect(excerptOf("[[known]], [[known|alias]] and [[unknown]]", titleOf)).toBe(
    "Known page, alias and unknown",
  );
});

it("cuts long text at a word", () => {
  const text = excerptOf("word ".repeat(200), none);

  expect(text.length).toBeLessThanOrEqual(201);
  expect(text.endsWith("word…")).toBe(true);
});

it("leaves out comments, even one the window cuts, and marks that mean nothing in one line", () => {
  expect(excerptOf("<!-- later:\nask again -->\nHello *there*, _friend_.", none)).toBe(
    "Hello there, friend.",
  );
  expect(excerptOf(`Hello\n<!-- ${"word ".repeat(2000)}-->`, none)).toBe("Hello");
  expect(excerptOf("- [ ] call\n- [x] done\n> [!note] Read this", none)).toBe(
    "call done Read this",
  );
  expect(excerptOf("2 * 3 * 4 in snake_case_name", none)).toBe("2 * 3 * 4 in snake_case_name");
});
