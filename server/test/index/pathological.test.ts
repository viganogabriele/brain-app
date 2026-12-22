import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { VaultIndex } from "../../src/index/vault-index.ts";
import { parseFrontmatter } from "../../src/vault/frontmatter.ts";
import { MAX_VAULT_FILE_BYTES } from "../../src/vault/safe-path.ts";
import { setField } from "../../src/writer/set-field.ts";

/**
 * Each takes a fraction of a second alone, and took from several seconds to minutes when the code was
 * quadratic. The limit leaves room for a busy machine.
 */
const LIMIT = 3000;
const full = { includePrivate: true };
const open = { includePrivate: false };

let root: string;
let index: VaultIndex | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "brain-pathological-"));
});

afterEach(async () => {
  index?.close();
  await rm(root, { recursive: true, force: true });
});

async function openWith(content: string) {
  await writeFile(join(root, "crafted.md"), content);
  const start = performance.now();
  index = await VaultIndex.open(root, { timezone: "UTC" });
  index.item("crafted.md", full);
  index.search("crafted", 10, full);

  return { index, ms: performance.now() - start };
}

const many = (count: number, text: (at: number) => string) =>
  Array.from({ length: count }, (_, at) => text(at)).join("");

describe("documents made to be slow", () => {
  it.each([
    ["brackets", "[".repeat(200_000)],
    ["images", "![".repeat(100_000)],
    ["links without an end", "[a](".repeat(100_000)],
    ["wikilinks without an end", "[[a|".repeat(100_000)],
    ["a heading with spaces inside", `# a${" ".repeat(200_000)}b`],
    ["headings with nothing in them", `#${" ".repeat(200_000)}\n`.repeat(2)],
    ["newlines", "\n".repeat(100_000)],
    ["list marks", "- ".repeat(100_000)],
    ["fences", "```\n".repeat(100_000)],
    ["fences of growing length", many(700, (at) => `${"`".repeat(700 - at)}\n`)],
    ["backquotes", "`".repeat(200_000)],
    ["comments", "<!--".repeat(100_000)],
    ["table rows", "a|b\n-|-\n".repeat(50_000)],
    ["frontmatter keys", `---\n${many(100_000, (at) => `k${at}:\n`)}---\n`],
    [
      "frontmatter keys within the cap",
      `---\n${many(12_000, (at) => `${at.toString(36)}:\n`)}---\n`,
    ],
    ["frontmatter blank lines", `---\na: 1\n${"\n".repeat(60_000)}b: 2\n---\n`],
    ["nested frontmatter", `---\na: ${"[".repeat(60_000)}\n---\n`],
    ["unclosed frontmatter", `---\n${"a: [\n".repeat(50_000)}`],
  ])("%s", async (_, content) => {
    const { ms, index: opened } = await openWith(content);
    expect(opened.item("crafted.md", full)).not.toBeNull();
    expect(ms).toBeLessThan(LIMIT);
  });

  it("20,000 unresolved links, each with its line", async () => {
    const { ms, index: opened } = await openWith(many(20_000, (at) => `[[missing-${at}]]\n`));
    const problems = opened.problems(full);
    expect(problems).toHaveLength(20_000);
    expect(problems.map((entry) => entry.line)).toEqual(
      Array.from({ length: 20_000 }, (_, at) => at + 1),
    );
    expect(ms).toBeLessThan(LIMIT);
  });

  it("thousands of unresolved links in one field, and escaped so that they are not found", async () => {
    const list = many(3000, (at) => `"\\x5b[m${at}]]",`);

    const { ms, index: opened } = await openWith(
      `---\nrelated: [${list}]\n---\n${"x\n".repeat(200_000)}`,
    );

    expect(opened.problems(open)).toHaveLength(3000);
    expect(ms).toBeLessThan(LIMIT);
  });

  it("more links and register rows than a call can take as arguments", async () => {
    await writeFile(
      join(root, "delegations.md"),
      `| id | team | title | lead | contributors | status |\n|---|---|---|---|---|---|\n${"a|\n".repeat(200_000)}`,
    );
    const { ms, index: opened } = await openWith("[[a]]".repeat(200_000));
    expect(opened.item("crafted.md", full)?.links).toHaveLength(200_000);
    expect(opened.delegations(full).warnings).toHaveLength(200_000);
    // Linear, but a great deal of it.
    expect(ms).toBeLessThan(LIMIT * 5);
  });
});

it("keeps the entries of a frontmatter with thousands of keys in order", () => {
  const parsed = parseFrontmatter(`---\n${many(3000, (at) => `k${at}: ${at}\n`)}---\n`);
  expect(parsed.ok).toBe(true);
  expect(parsed.entries.map((entry) => entry.lines.start)).toEqual(
    Array.from({ length: 3000 }, (_, at) => at + 1),
  );
});

it("writes a field next to a long run of spaces at once", () => {
  const start = performance.now();
  const outcome = setField(`---\na: "x${" ".repeat(60_000)}y" # note\n---\n`, "a", "z");
  expect(outcome).toEqual({ ok: true, content: "---\na: z # note\n---\n" });
  expect(performance.now() - start).toBeLessThan(LIMIT);
});

it("skips a file above the size cap, reports it to the owner and treats it as private", async () => {
  await writeFile(join(root, "huge.md"), "x".repeat(MAX_VAULT_FILE_BYTES + 1));
  await writeFile(join(root, "note.md"), "# Note\nSee [[huge]].\n");
  index = await VaultIndex.open(root, { timezone: "UTC" });

  expect(index.item("huge.md", full)).toBeNull();
  expect(index.isPrivatePath("huge.md")).toBe(true);
  expect(index.problems(full)).toContainEqual(
    expect.objectContaining({
      path: "huge.md",
      message: "File is larger than 1024 KiB: skipped",
    }),
  );
  expect(JSON.stringify(index.problems(open))).not.toContain("huge");
  expect(index.item("note.md", open)?.body).toBe("# Note\nSee ….\n");

  await writeFile(join(root, "huge.md"), "# Now small\n");
  await index.reload(["huge.md"]);
  expect(index.isPrivatePath("huge.md")).toBe(false);
  expect(index.item("note.md", open)?.body).toContain("[[huge]]");
});
