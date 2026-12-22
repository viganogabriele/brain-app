import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

const full = { includePrivate: true };
const publicView = { includePrivate: false };
const clock = () => new Date("2026-10-20T12:00:00Z");

describe("vault index", () => {
  let index: VaultIndex;
  let root: string;
  let cleanup: () => Promise<void>;
  beforeEach(async () => {
    ({ root, cleanup } = await copyExampleVault());
    index = await VaultIndex.open(root, {
      timezone: "UTC",
      now: clock,
      checkRunner: { run: async () => [] },
    });
  });
  afterEach(async () => {
    index.close();
    await cleanup();
  });

  it("builds collection counts, notes, titles and navigation order", () => {
    expect(
      index.collections(full).map((collection) => [collection.name, collection.count]),
    ).toEqual([
      ["tasks", 4],
      ["contacts", 6],
      ["gatherings", 4],
      ["books", 4],
      ["recipes", 3],
    ]);
    expect(
      index.collections(publicView).find((collection) => collection.name === "contacts")?.count,
    ).toBe(5);
    expect(index.notesCount(full)).toBe(index.notesCount(publicView) + 2);
    expect(index.notes(full).map((item) => item.path)).toContain("notes/sourdough.md");
    expect(index.items("unknown", full)).toBeNull();
    const titles = index.items("books", full)?.map((item) => item.title);
    expect(titles).toEqual(titles?.toSorted((a, b) => a.localeCompare(b)));
    expect(index.item("contacts/marta-quiroga.md", full)?.title).toBe("Marta Quiroga");
    expect(index.item("recipes/_template.md", full)).toBeNull();
  });

  it("resolves outgoing links and reverse links, including every link form", async () => {
    const detail = index.item("contacts/marta-quiroga.md", full);
    expect(detail?.links.map((link) => link.resolved)).toContain(
      "gatherings/river-city-meetup-2026.md",
    );
    expect(detail?.linked).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          item: expect.objectContaining({ path: "gatherings/river-city-meetup-2026.md" }),
          incoming: true,
          outgoing: true,
        }),
        expect.objectContaining({
          item: expect.objectContaining({ path: "tasks/plan-a-reading-group.md" }),
          outgoing: true,
        }),
      ]),
    );
    const content = await readFile(join(root, "notes/scratch.md"), "utf8");
    await writeFile(
      join(root, "notes/scratch.md"),
      content +
        "\n[[MARTA-QUIROGA|alias]] [[marta-quiroga#Heading]] [[CONTACTS/MARTA-QUIROGA.md]] [[contacts/marta-quiroga]] [[./contacts/marta-quiroga.md]] [[sourdough]] [[nobody-here]]\n",
    );
    await index.reload(["notes/scratch.md"]);
    expect(index.item("notes/scratch.md", full)?.links.map((link) => link.resolved)).toEqual([
      ...Array.from({ length: 5 }, () => "contacts/marta-quiroga.md"),
      "notes/sourdough.md",
      null,
    ]);
    expect(index.item("notes/scratch.md", full)?.linkCount).toBe(2);
    const graph = index.graph(full);
    expect(graph.edges).toContainEqual({
      source: "contacts/marta-quiroga.md",
      target: "gatherings/river-city-meetup-2026.md",
    });
    expect(new Set(graph.edges.map((edge) => JSON.stringify(edge))).size).toBe(graph.edges.length);
    expect(graph.edges.every((edge) => edge.source < edge.target)).toBe(true);
    expect(graph.nodes.find((node) => node.id === "contacts/marta-quiroga.md")?.tags).toEqual([
      "mentor",
      "data",
    ]);
  });

  it("reports fixture problems by kind and path with stable ids", async () => {
    expect(
      index
        .problems(full)
        .map((problem) => [problem.kind, problem.path])
        .toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    ).toEqual(
      [
        ["unresolved-link", "contacts/priya-natarajan.md"],
        ["missing-required", "contacts/sam-oduya.md"],
        ["enum-value", "gatherings/winter-swap-2026.md"],
        ["frontmatter", "notes/broken-frontmatter.md"],
        ["duplicate-slug", "notes/sourdough.md"],
        ["duplicate-slug", "recipes/sourdough.md"],
      ].toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    );
    expect(
      index.problems(full).find((problem) => problem.kind === "unresolved-link"),
    ).toMatchObject({ message: "Unresolved link [[nobody-here]]", field: null, line: 13 });
    const ids = index.problems(full).map((problem) => problem.id);
    await index.reload();
    expect(index.problems(full).map((problem) => problem.id)).toEqual(ids);
    await writeFile(
      join(root, "tasks/invalid.md"),
      "---\ntitle: Invalid\ndue: tomorrow\ndone: yes\n---\n",
    );
    await index.reload(["tasks/invalid.md"]);
    expect(index.item("tasks/invalid.md", full)?.problems.map((problem) => problem.kind)).toEqual([
      "wrong-type",
      "wrong-type",
    ]);
  });

  it("does not run vault schema check commands by default unless opted in or configured on the server", async () => {
    const calls: string[] = [];
    index.close();
    index = await VaultIndex.open(root, {
      timezone: "UTC",
      checkDebounceMs: 0,
      checkRunner: {
        run: async (command) => {
          calls.push(command);

          return [];
        },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls).toEqual([]);

    index.close();
    index = await VaultIndex.open(root, {
      timezone: "UTC",
      checkDebounceMs: 0,
      checkCommand: "echo custom-check",
      checkRunner: {
        run: async (command) => {
          calls.push(command);

          return ["custom warning mentioning contacts/jonas-weber.md", "general warning"];
        },
      },
    });
    await vi.waitFor(() => expect(calls).toEqual(["echo custom-check"]));
    expect(
      index
        .problems(publicView)
        .filter((problem) => problem.kind === "check")
        .map((problem) => problem.message),
    ).toEqual(["general warning"]);
    expect(index.problems(full).filter((problem) => problem.kind === "check")).toHaveLength(2);
  });

  it("runs the fixture check command when allowVaultCheck is enabled and preserves its path diagnostics", async () => {
    index.close();
    index = await VaultIndex.open(root, {
      timezone: "UTC",
      checkDebounceMs: 0,
      allowVaultCheck: true,
    });
    await vi.waitFor(() =>
      expect(index.problems(full)).toContainEqual(
        expect.objectContaining({
          kind: "check",
          path: "contacts/lena-okafor.md",
          message: "contacts/lena-okafor.md: no company",
        }),
      ),
    );
    expect(
      index
        .problems(full)
        .some(
          (problem) =>
            problem.kind === "check" && problem.path === null && problem.message.includes("failed"),
        ),
    ).toBe(false);
  });

  it("uses dates, done fields, partial dates and the injectable clock", () => {
    const today = index.today(publicView);
    expect(today.today).toBe("2026-10-20");
    expect(today.agenda.map((entry) => [entry.day, entry.item.path, entry.overdue])).toEqual([
      ["2026-10-10", "tasks/return-borrowed-book.md", true],
      ["2026-10-22", "tasks/send-meetup-questions.md", false],
      ["2026-10-24", "gatherings/river-city-meetup-2026.md", false],
      ["2026-11-02", "gatherings/winter-swap-2026.md", false],
    ]);
    expect(today.stale.map((entry) => entry.item.path)).toEqual([
      "contacts/lena-okafor.md",
      "contacts/tomas-ekberg.md",
    ]);
    expect(index.today(full).stale.map((entry) => entry.item.path)).toEqual([
      "contacts/jonas-weber.md",
      "contacts/lena-okafor.md",
      "contacts/tomas-ekberg.md",
    ]);
    expect(today.quickAddCollection).toBe("tasks");
    expect(today.problemCount).toBe(index.problems(publicView).length);
    expect(index.agenda("2026-10-01", "2026-10-30", full)).toContainEqual(
      expect.objectContaining({ day: "2026-10-30", done: true }),
    );
  });

  it("shows a readable extract around the match", async () => {
    await writeFile(
      join(root, "notes/harbour.md"),
      "# Harbour\n\n## Plan\n- A long opening sentence that comes before the word **lighthouse**, see [[sam-oduya]] and [the map](https://example.org/map).\n",
    );
    await index.reload(["notes/harbour.md"]);

    const [found] = index.search("lighthouse", 5, publicView);

    expect(found?.snippet).toMatch(/^… /);
    expect(found?.snippet).toContain("lighthouse, see sam oduya and the map.");
    expect(index.search("harbour", 1, publicView)[0]?.snippet).toMatch(/^Plan A long opening/);
  });

  it("searches titles, slugs, field values and body with prefix and fuzzy matching", () => {
    for (const [query, path] of [
      ["Quiet Garden", "reading/books/the-quiet-garden.md"],
      ["marta-quiroga", "contacts/marta-quiroga.md"],
      ["Fjord", "contacts/tomas-ekberg.md"],
      ["cumin", "recipes/lentil-soup.md"],
      ["cumi", "recipes/lentil-soup.md"],
      ["cumim", "recipes/lentil-soup.md"],
    ]) {
      expect(index.search(query ?? "", 50, full).map((result) => result.path)).toContain(path);
    }

    expect(index.search("   ", 10, full)).toEqual([]);
    expect(index.search("garden", 1, full)).toHaveLength(1);
  });
});
