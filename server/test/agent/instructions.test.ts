import { describe, expect, it } from "vite-plus/test";

import { agentInstructions } from "../../src/agent/instructions.ts";

const COCKPIT_LINES = [
  "The app's look and home pages are Markdown in the vault; edit them only when the user asks.",
  expect.stringMatching(/^`\.brain\/theme\.md` frontmatter: name, accent/),
  expect.stringMatching(/^`\.brain\/dashboards\/<name>\.md`: frontmatter title/),
  expect.stringMatching(/^Widget types: hero, tasks/),
];

describe("agentInstructions", () => {
  it("includes the context and every fixed rule, one per line", () => {
    expect(
      agentInstructions({
        today: "2026-10-20",
        timezone: "Europe/Rome",
        attachments: ["notes/a.md", "notes/b.md"],
        readonly: ["locked/**", "archive/*.md"],
        check: "python3 tools/check.py",
      }).split("\n"),
    ).toEqual([
      "Today is 2026-10-20. The user's timezone is Europe/Rome.",
      "Never run git. Edit files only inside the working directory.",
      "Keep frontmatter flat and follow the existing style. Link with [[slug]].",
      "Tasks live in Brain-app, outside the Markdown vault. Never create or edit Markdown files to manage tasks; direct the user to the Tasks section.",
      "In replies, refer to items as [[slug]] so the chat can link them.",
      "Do not modify readonly paths: locked/**, archive/*.md.",
      ...COCKPIT_LINES,
      "Attached item paths: notes/a.md, notes/b.md",
      "The server runs this trusted check after reviewing file safety; do not execute it: python3 tools/check.py",
    ]);
  });

  it("omits attachment and check sections when none are supplied", () => {
    const text = agentInstructions({
      today: "2026-10-20",
      timezone: "UTC",
      attachments: [],
      readonly: [],
      check: null,
    });

    expect(text).not.toContain("Attached");
    expect(text).not.toContain("check command");
    expect(text).toContain("readonly paths: none");
    expect(text).toContain("2026-10-20");
    expect(text).toContain("UTC");
  });
});
