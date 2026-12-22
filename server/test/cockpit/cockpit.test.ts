import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { addDays, todayIn } from "@brain/shared";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { readAppName } from "../../src/cockpit/app-name.ts";
import { createCockpitService } from "../../src/cockpit/service.ts";
import { GitQueue } from "../../src/git/queue.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

const exec = promisify(execFile);

const git = async (root: string, args: string[]) => (await exec("git", args, { cwd: root })).stdout;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function fixture(options: { bare?: boolean; timezone?: string; author?: string } = {}) {
  const vault = await copyExampleVault({ git: true });

  cleanups.push(vault.cleanup);

  if (options.bare) {
    await rm(join(vault.root, ".brain/theme.md"), { force: true });
    await rm(join(vault.root, ".brain/dashboards"), { recursive: true, force: true });
  }

  const index = await VaultIndex.open(vault.root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  cleanups.push(async () => index.close());

  const queue = new GitQueue({ root: vault.root, author: null, remote: null });
  let changes = 0;

  const cockpit = createCockpitService({
    root: vault.root,
    index,
    queue,
    author: options.author ?? null,
    timezone: options.timezone ?? "UTC",
    changed: () => {
      changes += 1;
    },
  });

  return { root: vault.root, cockpit, changes: () => changes };
}

describe("cockpit files", () => {
  it("reads the vault's own theme and dashboards", async () => {
    const { cockpit } = await fixture();
    const files = await cockpit.read();

    expect(files.theme).toMatchObject({ path: ".brain/theme.md", exists: true });
    expect(files.theme.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(files.dashboards.map((file) => file.path)).toEqual([
      ".brain/dashboards/home.md",
      ".brain/dashboards/kitchen.md",
    ]);
  });

  it("generates a theme and a home dashboard from the vault when none exist", async () => {
    const { cockpit } = await fixture({ bare: true });
    const files = await cockpit.read();

    expect(files.theme).toMatchObject({ path: ".brain/theme.md", exists: false, hash: null });
    expect(files.theme.source).toContain("accent: aurora");
    expect(files.dashboards).toHaveLength(1);
    expect(files.dashboards[0]).toMatchObject({ path: ".brain/dashboards/home.md", exists: false });
    expect(files.dashboards[0]?.source).toContain("type: hero");

    for (const type of ["tasks", "agenda", "study", "activity"])
      expect(files.dashboards[0]?.source).toContain(`type: ${type}\n`);
  });

  it("takes the first name of whoever the commits are made as, before a theme says otherwise", async () => {
    const { cockpit, root } = await fixture({ bare: true, author: "Ada Lovelace" });

    expect((await cockpit.read()).theme.source).toContain("name: Ada\n");
    expect(await readAppName(root, "Ada Lovelace")).toBe("Ada");
    await mkdir(join(root, ".brain"), { recursive: true });
    await writeFile(join(root, ".brain/theme.md"), "---\nname: Atlas\n---\n");
    expect(await readAppName(root, "Ada Lovelace")).toBe("Atlas");
  });

  it("creates a file with one app commit and reports it", async () => {
    const { root, cockpit, changes } = await fixture({ bare: true });
    const content = "---\ntitle: Work\n---\n\n```widget\ntype: tasks\nsize: l\n```\n";

    const outcome = await cockpit.write({
      path: ".brain/dashboards/work.md",
      content,
      baseHash: null,
    });

    expect(outcome).toMatchObject({ ok: true, result: { path: ".brain/dashboards/work.md" } });
    expect(await readFile(join(root, ".brain/dashboards/work.md"), "utf8")).toBe(content);
    expect((await git(root, ["log", "-1", "--format=%s"])).trim()).toBe(
      "app: create .brain/dashboards/work.md",
    );
    expect(changes()).toBe(1);

    const files = await cockpit.read();

    expect(files.dashboards.map((file) => file.path)).toEqual([".brain/dashboards/work.md"]);
    expect(files.dashboards[0]?.hash).toBe(sha256(content));
  });

  it("refuses a stale base hash and leaves the file alone", async () => {
    const { root, cockpit } = await fixture();

    await mkdir(join(root, ".brain"), { recursive: true });
    await writeFile(join(root, ".brain/theme.md"), "---\naccent: lime\n---\n");

    const outcome = await cockpit.write({
      path: ".brain/theme.md",
      content: "---\naccent: rose\n---\n",
      baseHash: sha256("something else"),
    });

    expect(outcome).toMatchObject({ ok: false, status: 409 });
    expect(await readFile(join(root, ".brain/theme.md"), "utf8")).toBe("---\naccent: lime\n---\n");
  });

  it("only writes the theme and dashboard files", async () => {
    const { cockpit } = await fixture();

    for (const path of [
      ".brain/schema.json",
      ".brain/dashboards/../schema.md",
      ".brain/dashboards/Bad Name.md",
      "notes/garden-plan.md",
      ".git/config",
    ]) {
      expect(await cockpit.write({ path, content: "x", baseHash: null })).toMatchObject({
        ok: false,
        status: 422,
      });
    }
  });

  it("removes a dashboard with a commit, but never the theme", async () => {
    const { root, cockpit } = await fixture();
    const content = "---\ntitle: Old\n---\n";

    await cockpit.write({ path: ".brain/dashboards/old.md", content, baseHash: null });

    expect(
      await cockpit.remove({ path: ".brain/theme.md", baseHash: sha256(content) }),
    ).toMatchObject({ ok: false, status: 422 });
    expect(
      await cockpit.remove({ path: ".brain/dashboards/old.md", baseHash: sha256(content) }),
    ).toMatchObject({ ok: true });
    expect((await git(root, ["log", "-1", "--format=%s"])).trim()).toBe(
      "app: remove .brain/dashboards/old.md",
    );
  });

  it("counts commits per day for the activity heatmap", async () => {
    const { cockpit } = await fixture();

    await cockpit.write({ path: ".brain/dashboards/a.md", content: "a\n", baseHash: null });

    const days = await cockpit.activity(7, false);

    expect(days).toHaveLength(7);
    expect(days.at(-1)?.date).toBe(new Date().toISOString().slice(0, 10));
    expect(days.reduce((sum, day) => sum + day.count, 0)).toBeGreaterThanOrEqual(1);
  });

  it("does not count a change to an issue without private items", async () => {
    const { cockpit, root } = await fixture();

    const count = async (includePrivate: boolean) =>
      (await cockpit.activity(1, includePrivate)).reduce((sum, day) => sum + day.count, 0);

    const before = [await count(false), await count(true)];
    await mkdir(join(root, ".brain/issues/a"), { recursive: true });
    await writeFile(join(root, ".brain/issues/a/secret-plan.md"), "---\nproject: gone\n---\n");
    await git(root, ["add", "-A"]);
    await git(root, ["commit", "-m", "app: create issue"]);

    expect([await count(false), await count(true)]).toEqual([before[0], (before[1] ?? 0) + 1]);
  });

  it("counts activity per day in the vault's time zone", async () => {
    // UTC+14: its date differs from UTC's for most of the day.
    const timezone = "Pacific/Kiritimati";
    const { cockpit } = await fixture({ timezone });

    await cockpit.write({ path: ".brain/dashboards/a.md", content: "a\n", baseHash: null });

    const days = await cockpit.activity(3, false);

    expect(days.map((day) => day.date)).toEqual([
      addDays(todayIn(timezone), -2),
      addDays(todayIn(timezone), -1),
      todayIn(timezone),
    ]);
    expect(days.at(-1)?.count).toBeGreaterThanOrEqual(1);
  });
});

describe("symlinks planted in the vault", () => {
  const HOME = ".brain/dashboards/home.md";
  const THEME = ".brain/theme.md";

  it("does not read a dashboard or the theme through a symlink", async () => {
    const { cockpit, root } = await fixture();
    await writeFile(join(root, "secret.txt"), "name: Leaked\n");
    await rm(join(root, HOME));
    await rm(join(root, THEME));
    await symlink("/dev/zero", join(root, HOME));
    await symlink(join(root, "secret.txt"), join(root, ".brain/dashboards/leak.md"));
    await symlink(join(root, "secret.txt"), join(root, THEME));

    const files = await cockpit.read();
    expect(files.dashboards.map((file) => file.path)).toEqual([".brain/dashboards/kitchen.md"]);
    expect(files.theme.exists).toBe(false);
    expect(JSON.stringify(files)).not.toContain("Leaked");
    expect(await readAppName(root, "Ada Lovelace")).toBe(
      await readAppName(join(root, "none"), "Ada"),
    );
  });

  it("does not list or write a dashboard in a folder that is a symlink", async () => {
    const { cockpit, root } = await fixture();
    const outside = join(root, "notes");
    await rm(join(root, ".brain/dashboards"), { recursive: true });
    await symlink(outside, join(root, ".brain/dashboards"));

    const files = await cockpit.read();
    expect(files.dashboards).toEqual([expect.objectContaining({ path: HOME, exists: false })]);

    const result = await cockpit.write({ path: HOME, content: "x\n", baseHash: null });
    expect(result).toMatchObject({ ok: false, status: 422 });
    await expect(readFile(join(outside, "home.md"))).rejects.toThrow();
  });

  it("neither overwrites nor removes a dashboard that is a symlink", async () => {
    const { cockpit, root } = await fixture();
    await rm(join(root, HOME));
    await symlink(join(root, "notes/scratch.md"), join(root, HOME));
    const before = await readFile(join(root, "notes/scratch.md"), "utf8");

    for (const baseHash of [null, sha256(before)])
      expect(await cockpit.write({ path: HOME, content: "x\n", baseHash })).toMatchObject({
        ok: false,
        status: 422,
      });
    expect(await cockpit.remove({ path: HOME, baseHash: sha256(before) })).toMatchObject({
      ok: false,
      status: 422,
    });
    expect(await readFile(join(root, "notes/scratch.md"), "utf8")).toBe(before);
  });
});
