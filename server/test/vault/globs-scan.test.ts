import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { compileRules } from "../../src/vault/globs.ts";
import {
  isCandidatePath,
  isTemplatePath,
  readVaultFile,
  toVaultFile,
} from "../../src/vault/read-file.ts";
import { scanVault } from "../../src/vault/scan.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

const cleanups: Array<() => Promise<void>> = [];
const run = promisify(execFile);

const RuleSchema = z.object({
  ignore: z.array(z.string()),
  private: z.array(z.string()),
  readonly: z.array(z.string()),
});

const noRules = compileRules({ ignore: [], private: [], readonly: [] });

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function fixture(git = false) {
  const vault = await copyExampleVault({ git });

  cleanups.push(vault.cleanup);

  const schema = RuleSchema.parse(
    JSON.parse(await readFile(join(vault.root, ".brain/schema.json"), "utf8")),
  );

  return { root: vault.root, rules: compileRules(schema) };
}

describe("compileRules", () => {
  it("matches basename globs at any depth and slash globs from the root", () => {
    const rules = compileRules({
      ignore: ["*.base", "tools/**"],
      private: ["secret.md", "journal/*.md"],
      readonly: ["locked.md", "docs/fixed.md"],
    });

    expect(rules.isIgnored("table.base")).toBe(true);
    expect(rules.isIgnored("deep/nested/table.base")).toBe(true);
    expect(rules.isIgnored("deep/.table.base")).toBe(true);
    expect(rules.isIgnored("tools/a.md")).toBe(true);
    expect(rules.isIgnored("tools")).toBe(true);
    expect(rules.isIgnored("deep/tools/a.md")).toBe(false);
    expect(rules.isIgnored("table.base.md")).toBe(false);
    expect(rules.isPrivatePath("deep/secret.md")).toBe(true);
    expect(rules.isPrivatePath("journal/a.md")).toBe(true);
    expect(rules.isPrivatePath("deep/journal/a.md")).toBe(false);
    expect(rules.isReadonly("deep/locked.md")).toBe(true);
    expect(rules.isReadonly("docs/fixed.md")).toBe(true);
    expect(rules.isReadonly("deep/docs/fixed.md")).toBe(false);
    expect(rules.isIgnored("secret.md")).toBe(false);
    expect(rules.isIgnored("locked.md")).toBe(false);
    expect(rules.isPrivatePath("locked.md")).toBe(false);
  });

  it("matches dot segments with dot: true and handles empty rule lists", () => {
    const rules = compileRules({ ignore: ["cache/**"], private: [], readonly: [] });

    expect(rules.isIgnored("cache/.nested/a.md")).toBe(true);
    expect(noRules.isIgnored("a.md")).toBe(false);
    expect(noRules.isPrivatePath("a.md")).toBe(false);
    expect(noRules.isReadonly("a.md")).toBe(false);
  });
});

describe("scanVault", () => {
  it("returns exact sorted item and template lists with flags from the schema", async () => {
    const { root, rules } = await fixture();
    const result = await scanVault(root, rules);

    expect(result.items.map((file) => file.path)).toEqual([
      "AGENTS.md",
      "CLAUDE.md",
      "contacts/jonas-weber.md",
      "contacts/lena-okafor.md",
      "contacts/marta-quiroga.md",
      "contacts/priya-natarajan.md",
      "contacts/sam-oduya.md",
      "contacts/tomas-ekberg.md",
      "gatherings/bread-workshop-2026.md",
      "gatherings/harbour-conf-2025.md",
      "gatherings/river-city-meetup-2026.md",
      "gatherings/winter-swap-2026.md",
      "index.md",
      "journal/2026-10-01.md",
      "journal/diary.md",
      "journal/garden.md",
      "notes/about.md",
      "notes/broken-frontmatter.md",
      "notes/garden-plan.md",
      "notes/manifesto.md",
      "notes/scratch.md",
      "notes/sourdough.md",
      "reading/books/rivers-of-salt.md",
      "reading/books/small-machines.md",
      "reading/books/the-long-table.md",
      "reading/books/the-quiet-garden.md",
      "recipes/green-curry.md",
      "recipes/lentil-soup.md",
      "recipes/sourdough.md",
      "tasks/book-hall-for-swap.md",
      "tasks/plan-a-reading-group.md",
      "tasks/return-borrowed-book.md",
      "tasks/send-meetup-questions.md",
    ]);
    expect(result.templates.map((file) => file.path)).toEqual([
      "contacts/_template.md",
      "gatherings/_template.md",
      "reading/books/template.md",
      "recipes/_template.md",
      "tasks/_template.md",
    ]);
    expect(result.items.filter((file) => file.isPrivate).map((file) => file.path)).toEqual([
      "contacts/jonas-weber.md",
      "journal/diary.md",
    ]);
    expect(result.items.filter((file) => file.isReadonly).map((file) => file.path)).toEqual([
      "notes/manifesto.md",
    ]);
    expect(result.templates.every((file) => file.isTemplate)).toBe(true);
    expect(result.items.every((file) => !file.isTemplate)).toBe(true);
  });

  it("prunes hidden, dependency and ignored folders and skips all symlinks", async () => {
    const { root, rules } = await fixture();

    for (const directory of [
      ".brain",
      ".obsidian",
      "tools",
      "node_modules",
      "notes/.hidden",
      "notes/node_modules",
    ]) {
      await mkdir(join(root, directory), { recursive: true });
      await writeFile(join(root, directory, "excluded.md"), "# Excluded");
    }

    await symlink(join(root, "notes/about.md"), join(root, "linked.md"));
    await symlink(join(root, "contacts"), join(root, "linked-folder"));
    await symlink(root, join(root, "cycle"));
    await symlink(join(root, "missing.md"), join(root, "dangling.md"));

    const result = await scanVault(root, rules);

    expect([...result.items, ...result.templates]).toHaveLength(38);
    expect(result.items.some((file) => file.path.includes("excluded"))).toBe(false);
    expect(result.items.some((file) => file.path.includes("linked"))).toBe(false);
  });

  it("copies bytes unchanged and can initialize a clean main branch using configured identity", async () => {
    const { root, rules } = await fixture(true);
    const { stdout: branch } = await run("git", ["branch", "--show-current"], { cwd: root });
    const { stdout: subject } = await run("git", ["log", "-1", "--format=%s"], { cwd: root });
    const { stdout: status } = await run("git", ["status", "--porcelain"], { cwd: root });

    expect(branch.trim()).toBe("main");
    expect(subject.trim()).toBe("initial");
    expect(status).toBe("");

    const file = await readVaultFile(root, "notes/garden-plan.md", rules);

    const original = await readFile(
      join(import.meta.dirname, "../../../examples/vault/notes/garden-plan.md"),
    );

    expect(file?.content).toBe(original.toString("utf8"));
    expect(file?.hash).toBe(createHash("sha256").update(original).digest("hex"));
  });
});

describe("readVaultFile", () => {
  it("returns null for ignored, non-markdown, hidden and missing paths", async () => {
    const { root, rules } = await fixture();

    for (const path of [
      "tools/check.md",
      "package.json",
      "notes/attachments/readme.txt",
      ".brain/schema.json",
      "notes/missing.md",
      "notes/about.md/child.md",
    ]) {
      expect(await readVaultFile(root, path, rules)).toBeNull();
    }

    const file = await readVaultFile(root, "notes/scratch.md", rules);
    const info = await stat(join(root, "notes/scratch.md"));

    expect(file).toMatchObject({
      path: "notes/scratch.md",
      slug: "scratch",
      mtimeMs: info.mtimeMs,
    });
    expect(await readVaultFile(root, "contacts/_template.md", rules)).toMatchObject({
      isTemplate: true,
    });
  });

  it("only treats boolean true as a frontmatter privacy flag", () => {
    expect(
      toVaultFile("a.md", Buffer.from('---\nprivate: "true"\n---'), 0, noRules).isPrivate,
    ).toBe(false);
    expect(toVaultFile("a.md", Buffer.from("---\nprivate: true\n---"), 0, noRules).isPrivate).toBe(
      true,
    );
  });

  it("hashes raw bytes and preserves the decoded BOM", () => {
    const bytes = Buffer.from("\uFEFF---\r\ntitle: 東京 🍞\r\n---\r\nbody");
    const file = toVaultFile("folder/a.md", bytes, 123, noRules);

    expect(file.content).toBe(bytes.toString("utf8"));
    expect(file.hash).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(file.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(file.body).toBe("body");
    expect(file.mtimeMs).toBe(123);
    expect(file.slug).toBe("a");
  });
});

describe("candidate and template paths", () => {
  it("includes templates, excludes hidden segments and requires a vault-relative markdown path", () => {
    for (const path of ["a.md", "dir/a.md", "_template.md", "dir/template.md"]) {
      expect(isCandidatePath(path, noRules)).toBe(true);
    }

    for (const path of [
      ".a.md",
      "dir/.hidden/a.md",
      "node_modules/a.md",
      "dir/node_modules/a.md",
      "a.txt",
      "a.md.bak",
      "/a.md",
      "../a.md",
      "dir/./a.md",
      "dir//a.md",
    ]) {
      expect(isCandidatePath(path, noRules)).toBe(false);
    }

    const rules = compileRules({ ignore: ["skip"], private: [], readonly: [] });

    expect(isCandidatePath("dir/skip/a.md", rules)).toBe(false);
    expect(isTemplatePath("dir/_draft.md")).toBe(true);
    expect(isTemplatePath("dir/template.md")).toBe(true);
    expect(isTemplatePath("_dir/regular.md")).toBe(false);
    expect(isTemplatePath("dir/templates.md")).toBe(false);
  });
});
