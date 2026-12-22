import { unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PRIVATE_LINE } from "@brain/shared";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { VaultIndex } from "../../src/index/vault-index.ts";
import type { Visibility } from "../../src/index/vault-index.ts";
import { compileRules } from "../../src/vault/globs.ts";
import { scanVault } from "../../src/vault/scan.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

function everyQuery(index: VaultIndex, v: Visibility) {
  const collections = index.collections(v);
  const items = collections.flatMap((collection) => index.items(collection.name, v) ?? []);
  const notes = index.notes(v);

  return {
    collections,
    notesCount: index.notesCount(v),
    notes,
    items,
    details: [...items, ...notes].map((item) => index.item(item.path, v)),
    graph: index.graph(v),
    search: [
      "garden",
      "Teacher",
      "jonas",
      "diary",
      "555",
      "blue pot",
      "Tomas hated",
      "phone",
      "Marta",
    ].map((word) => index.search(word, 100, v)),
    agenda: index.agenda("1000-01-01", "9999-12-31", v),
    today: index.today(v),
    problems: index.problems(v),
  };
}

describe("privacy across every index query", () => {
  let index: VaultIndex;
  let root: string;
  let cleanup: () => Promise<void>;
  beforeEach(async () => {
    ({ root, cleanup } = await copyExampleVault());
    index = await VaultIndex.open(root, {
      timezone: "UTC",
      now: () => new Date("2026-10-20T12:00:00Z"),
      checkRunner: { run: async () => [] },
    });
  });
  afterEach(async () => {
    index.close();
    await cleanup();
  });
  it("withholds private items, links and every fixture private line", async () => {
    const scan = await scanVault(root, compileRules(index.model.rules));
    const hidden = scan.items.filter((file) => file.isPrivate);

    const lines = scan.items.flatMap((file) =>
      file.content.split(/\r?\n/).filter((line) => PRIVATE_LINE.test(line)),
    );

    expect(hidden.length).toBeGreaterThan(0);
    expect(lines.length).toBeGreaterThan(0);
    const publicData = JSON.stringify(everyQuery(index, { includePrivate: false }));
    const privateData = JSON.stringify(everyQuery(index, { includePrivate: true }));

    for (const text of [...hidden.map((file) => file.path), ...lines]) {
      const encoded = JSON.stringify(text).slice(1, -1);
      expect(publicData).not.toContain(encoded);
      expect(privateData).toContain(encoded);
    }

    for (const file of hidden) {
      expect(publicData).not.toContain(`[[${file.slug}`);
      expect(privateData).toContain(file.slug);
      expect(index.item(file.path, { includePrivate: false })).toBeNull();
      expect(index.item(file.path, { includePrivate: true })).not.toBeNull();
    }

    for (const file of scan.items.filter(
      (candidate) => !candidate.isPrivate && PRIVATE_LINE.test(candidate.content),
    )) {
      expect(index.item(file.path, { includePrivate: false })?.source).toBeNull();
      expect(index.item(file.path, { includePrivate: true })?.source).toBe(file.content);
    }

    for (const query of ["Teacher", "555-0100"])
      expect(index.search(query, 100, { includePrivate: false })).toEqual([]);
  });
  it("preserves public prose and redacts only links resolving to private or deleted items", async () => {
    const path = "notes/public-reference.md";
    const prose = "We make plans; plans.md and notes/plans.md are plain text.";
    const plain = `# Reference\n${prose}\n`;
    const links = "[[PLANS]] [[./NOTES/PLANS.MD#Details|the schedule]] [[plans-public]]";
    const content = plain + links + "\n";
    await writeFile(join(root, "notes/plans.md"), "---\nprivate: true\n---\n# Plans\n");
    await writeFile(join(root, "notes/plans-public.md"), "# Public plans\n");
    await writeFile(join(root, path), plain);
    await index.reload(["notes/plans.md", "notes/plans-public.md", path]);
    expect(index.item(path, { includePrivate: false })).toMatchObject({
      body: plain,
      source: plain,
    });

    await writeFile(join(root, path), content);
    await index.reload([path]);
    const expectedBody = plain + "… the schedule [[plans-public]]\n";

    for (let pass = 0; pass < 2; pass += 1) {
      const item = index.item(path, { includePrivate: false });
      expect(item?.body).toBe(expectedBody);
      expect(item?.source).toBeNull();
      expect(item?.links.map((link) => link.resolved)).toEqual([
        null,
        null,
        "notes/plans-public.md",
      ]);
      expect(item?.problems).toEqual([]);

      const result = index
        .search("plans", 100, { includePrivate: false })
        .find((entry) => entry.path === path);

      expect(result?.snippet).toContain(prose);
      expect(result?.snippet).toContain("… the schedule");
      expect(result?.snippet).not.toContain("[[PLANS]]");
      expect(result?.snippet).not.toContain("[[./NOTES/PLANS.MD");
      expect(index.item(path, { includePrivate: true })?.source).toBe(content);

      if (pass === 0) {
        await unlink(join(root, "notes/plans.md"));
        await index.reload(["notes/plans.md"]);
      }
    }

    await writeFile(join(root, "contacts/plans.md"), "# Public plans\n");
    await index.reload(["contacts/plans.md"]);
    expect(index.item(path, { includePrivate: false })?.body).toBe(
      plain + "[[PLANS]] the schedule [[plans-public]]\n",
    );
    expect(index.item(path, { includePrivate: false })?.links[0]?.resolved).toBe(
      "contacts/plans.md",
    );
    await writeFile(join(root, "notes/plans.md"), "---\nprivate: true\n---\n# Plans\n");
    await index.reload(["notes/plans.md"]);
    expect(index.item(path, { includePrivate: false })?.links[0]?.resolved).toBe(
      "contacts/plans.md",
    );
  });
  it("redacts links inside code, whatever the state of the fences", async () => {
    const path = "notes/code.md";
    await writeFile(
      join(root, path),
      "# Code\n`[[diary]]`\n```\n~~~\n[[jonas-weber]]\n```\n[[jonas-weber|J]]\n````\n```\n[[diary#x]] [[jonas-weber`x`]]\n",
    );
    await index.reload([path]);
    const item = index.item(path, { includePrivate: false });
    expect(item?.body).toBe("# Code\n`…`\n```\n~~~\n…\n```\nJ\n````\n```\n… [[jonas-weber`x`]]\n");
    expect(item?.source).toBeNull();
    expect(index.item(path, { includePrivate: true })?.links.map((link) => link.raw)).toEqual([
      "[[jonas-weber|J]]",
    ]);
  });
  it("redacts a link that code starts inside of", async () => {
    await writeFile(join(root, "notes/code.md"), "See [[jonas-weber`x`]].\n");
    await index.reload(["notes/code.md"]);
    expect(index.item("notes/code.md", { includePrivate: false })?.body).toBe("See ….\n");
  });
  it("redacts other text as it does page bodies, and unresolved links when asked", () => {
    const text = "[[diary]] [[jonas-weber|J]] [[marta-quiroga]] [[nobody-here]] [[nobody-here|N]]";
    expect(index.redact(text)).toBe("… J [[marta-quiroga]] [[nobody-here]] [[nobody-here|N]]");
    expect(index.redact(text, { unresolved: true })).toBe("… J [[marta-quiroga]] … N");
  });
  it("remembers private paths across restarts, also of files deleted in between", async () => {
    let stored: string[] = [];

    const privatePaths = {
      load: () => stored,
      hadRules: () => null,
      save: (paths: string[]) => {
        stored = paths;
      },
    };

    const reopen = async () => {
      index.close();
      index = await VaultIndex.open(root, { timezone: "UTC", privatePaths });
    };

    await writeFile(join(root, "notes/linked.md"), "[[jonas-weber]] [[diary]] [[scratch]]\n");
    await reopen();
    expect(stored).toContain("contacts/jonas-weber.md");
    expect(stored).not.toContain("notes/scratch.md");

    await unlink(join(root, "contacts/jonas-weber.md"));
    await index.reload(["contacts/jonas-weber.md"]);
    await reopen();
    index.close();
    await unlink(join(root, "journal/diary.md"));
    await unlink(join(root, "notes/scratch.md"));
    await reopen();
    expect(index.item("notes/linked.md", { includePrivate: false })?.body).toBe(
      "… … [[scratch]]\n",
    );
    expect(index.isPrivatePath("contacts/jonas-weber.md")).toBe(true);
    expect(index.isPrivatePath("notes/scratch.md")).toBe(false);
  });
  it("hides a page whose frontmatter does not parse, with its name and what it says", async () => {
    await writeFile(
      join(root, "notes/slipped.md"),
      "---\nprivate: true\ntitle: [unclosed\n---\nSequesteredtoken\n",
    );
    await writeFile(join(root, "notes/linked.md"), "See [[slipped]].\n");
    await index.reload(["notes/slipped.md", "notes/linked.md"]);
    const text = JSON.stringify(everyQuery(index, { includePrivate: false }));
    expect(text).not.toContain("slipped");
    expect(text).not.toContain("Sequesteredtoken");
    expect(index.problems({ includePrivate: true })).toContainEqual(
      expect.objectContaining({ kind: "frontmatter", path: "notes/slipped.md" }),
    );
  });
  it("tells the owner how many files are hidden because they cannot be read, and tokens nothing", async () => {
    const owner = { includePrivate: false };
    const token = { includePrivate: false, hideUnresolved: true };
    const all = { includePrivate: true };

    const notice = () =>
      index.problems(owner).flatMap((entry) => (entry.path === null ? [entry.message] : []));

    // The example vault has one broken note of its own.
    await unlink(join(root, "notes/broken-frontmatter.md"));
    await index.reload();
    const hiddenBefore = index.hiddenCount(owner);
    const contactsBefore = index.hiddenCount(owner, "contacts");
    const tokenBefore = JSON.stringify(everyQuery(index, token));
    expect(notice()).toEqual([]);

    await writeFile(join(root, "contacts/oversized.md"), "a".repeat(1024 * 1024 + 1));
    await index.reload(["contacts/oversized.md"]);
    expect(notice()).toEqual([
      "1 file is hidden because it cannot be read. Turn on Show private to see it.",
    ]);
    expect(index.hiddenCount(owner, "contacts")).toBe(contactsBefore + 1);

    await writeFile(join(root, "notes/slipped.md"), "---\ntitle: [unclosed\n---\n");
    await index.reload(["notes/slipped.md"]);
    expect(notice()).toEqual([
      "2 files are hidden because they cannot be read. Turn on Show private to see them.",
    ]);
    expect(index.hiddenCount(owner)).toBe(hiddenBefore + 2);
    expect(JSON.stringify(everyQuery(index, owner))).not.toMatch(/oversized|slipped/);

    expect(JSON.stringify(everyQuery(index, token))).toBe(tokenBefore);
    expect(index.hiddenCount(token)).toBe(0);
    expect(index.problems(all).map((entry) => entry.path)).toEqual(
      expect.arrayContaining(["contacts/oversized.md", "notes/slipped.md"]),
    );
    expect(index.problems(all).some((entry) => entry.path === null)).toBe(false);
  });
  it("drops whole marked fields, including continuation lines, titles and links", async () => {
    await writeFile(
      join(root, "notes/marked.md"),
      '---\ntitle: Sequesteredtoken label # [private]\nsecret: |\n  Sequesteredtoken field content\n  [PRIVATE]\nrelated: "[[marta-quiroga]]" # [private]\n---\n# Public heading\nPublic body.\n',
    );
    await index.reload(["notes/marked.md"]);
    const item = index.item("notes/marked.md", { includePrivate: false });
    expect(item?.title).toBe("Public heading");
    expect(item?.fields).toEqual({});
    expect(item?.source).toBeNull();
    expect(item?.links).toEqual([]);
    expect(index.search("Sequesteredtoken", 100, { includePrivate: false })).toEqual([]);
    expect(
      index.search("Sequesteredtoken", 100, { includePrivate: true }).map((result) => result.path),
    ).toContain("notes/marked.md");
  });
  it("keeps hidden links unresolved and redacted after the private file is deleted", async () => {
    await writeFile(
      join(root, "notes/linked.md"),
      "# Linked\n[[jonas-weber|alias]] [[contacts/jonas-weber.md#Section]]\n",
    );
    await index.reload(["notes/linked.md"]);
    const before = index.item("notes/linked.md", { includePrivate: false });
    expect(before?.links).toHaveLength(2);
    expect(before?.links.every((link) => link.resolved === null)).toBe(true);
    expect(before?.source).toBeNull();
    expect(before?.problems).toEqual([]);
    await unlink(join(root, "contacts/jonas-weber.md"));
    await index.reload(["contacts/jonas-weber.md"]);
    expect(JSON.stringify(everyQuery(index, { includePrivate: false }))).not.toContain(
      "jonas-weber",
    );
    expect(index.item("notes/linked.md", { includePrivate: false })?.problems).toEqual([]);
  });
});
