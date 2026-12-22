import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_THEME,
  isCockpitPath,
  newWidget,
  parseDashboard,
  parseTheme,
  serializeDashboard,
  serializeTheme,
  themeExtras,
} from "../src/index.ts";

const save = (yaml: string) =>
  serializeDashboard(
    parseDashboard(".brain/dashboards/x.md", `---\ntitle: X\ncollections: ${yaml}\n---\n`),
  );

const SOURCE = `---
title: Work
icon: briefcase
order: 5
owner: me
---

Intro line with a [[link]].

\`\`\`widget
type: collection
title: Active
size: l
height: 2
collection: books
where:
  status: reading
\`\`\`

## Later

\`\`\`widget
type: [broken
\`\`\`
`;

describe("dashboard files", () => {
  it("reads frontmatter, widget blocks and the Markdown between them", () => {
    const dashboard = parseDashboard(".brain/dashboards/work.md", SOURCE);

    expect(dashboard.name).toBe("work");
    expect(dashboard.meta).toMatchObject({ title: "Work", icon: "briefcase", order: 5 });
    expect(dashboard.extras).toEqual({ owner: "me" });
    expect(dashboard.blocks.map((block) => block.kind)).toEqual([
      "markdown",
      "widget",
      "markdown",
      "widget",
    ]);
    expect(dashboard.blocks[1]).toMatchObject({
      type: "collection",
      title: "Active",
      size: "l",
      height: 2,
      options: { collection: "books", where: { status: "reading" } },
      error: null,
    });
    expect(dashboard.blocks[3]).toMatchObject({ type: "invalid" });
    expect(dashboard.blocks[3]?.kind === "widget" && dashboard.blocks[3].error).toBeTruthy();
  });

  it("writes back what it read, keeping unknown keys and broken blocks verbatim", () => {
    const dashboard = parseDashboard(".brain/dashboards/work.md", SOURCE);
    const again = parseDashboard(".brain/dashboards/work.md", serializeDashboard(dashboard));

    expect(again.meta).toEqual(dashboard.meta);
    expect(again.extras).toEqual(dashboard.extras);
    expect(again.blocks).toEqual(dashboard.blocks);
    expect(serializeDashboard(dashboard)).toContain("type: [broken");
  });

  it("keeps the collections of a space through a save, even when they cannot be read", () => {
    expect(save("[shelves, 2026]")).toContain("shelves");
    expect(save("[shelves, 2026]")).toContain("2026");
    expect(save("{ mine: shelves }")).toContain("mine: shelves");
  });

  it("falls back to safe layout values and titles from the file name", () => {
    const dashboard = parseDashboard(
      ".brain/dashboards/reading-list.md",
      "```widget\ntype: stat\nsize: huge\nheight: 9\n```\n",
    );

    expect(dashboard.meta.title).toBe("Reading List");
    expect(dashboard.blocks[0]).toMatchObject({ size: "m", height: 1 });
  });

  it("serializes a new widget with layout first and empty options left out", () => {
    const text = serializeDashboard({
      meta: { title: "T", icon: "x", description: "", order: 1 },
      extras: {},
      blocks: [newWidget("tasks", { list: "", limit: 3, prompts: [] }, { size: "s", height: 2 })],
    });

    expect(text).toContain("```widget\ntype: tasks\nsize: s\nheight: 2\nlimit: 3\n```");
  });
});

describe("theme file", () => {
  it("falls back per key and keeps keys it does not know", () => {
    const source = "---\naccent: '#ff0000'\nglow: loud\nfont: comic\nmine: yes\n---\nNotes\n";
    const { theme, body } = parseTheme(source);

    expect(theme.accent).toBe("#ff0000");
    expect(theme.glow).toBe(DEFAULT_THEME.glow);
    expect(theme.font).toBe(DEFAULT_THEME.font);
    expect(body).toBe("Notes\n");

    const written = serializeTheme({ ...theme, accent: "violet" }, body, themeExtras(source));

    expect(parseTheme(written).theme.accent).toBe("violet");
    expect(written).toContain("mine: yes");
    expect(written.endsWith("Notes\n")).toBe(true);
  });

  it("clamps numbers out of range instead of dropping them", () => {
    const { theme } = parseTheme("---\nglow: 150\nradius: -4\n---\n");

    expect(theme.glow).toBe(100);
    expect(theme.radius).toBe(0);
    expect(parseTheme("---\nglow: lots\n---\n").theme.glow).toBe(DEFAULT_THEME.glow);
  });

  it("reports unreadable frontmatter instead of reading it as empty", () => {
    expect(parseTheme("---\naccent: [unclosed\n---\n").error).not.toBeNull();
  });
});

describe("cockpit paths", () => {
  it("accepts only the theme and dashboard files", () => {
    expect(isCockpitPath(".brain/theme.md")).toBe(true);
    expect(isCockpitPath(".brain/dashboards/home.md")).toBe(true);
    expect(isCockpitPath(".brain/dashboards/Home.md")).toBe(false);
    expect(isCockpitPath(".brain/dashboards/a/b.md")).toBe(false);
    expect(isCockpitPath(".brain/schema.json")).toBe(false);
    expect(isCockpitPath("notes/x.md")).toBe(false);
  });
});
