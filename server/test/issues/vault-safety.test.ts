import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { GitQueue } from "../../src/git/queue.ts";
import { git } from "../../src/git/run.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { createIssuesService } from "../../src/issues/service.ts";
import { openTaskStore, type TaskStore } from "../../src/tasks/store.ts";

let directory: string;
let root: string;
let index: VaultIndex;
let tasks: TaskStore;
let issues: ReturnType<typeof createIssuesService>;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "brain-issue-safety-"));
  root = join(directory, "vault");
  await mkdir(join(root, ".brain/issues"), { recursive: true });
  await mkdir(join(directory, "outside"));
  await writeFile(join(root, "alpha.md"), "# Alpha\n");
  await git(root, ["init", "-q"]);
  index = await VaultIndex.open(root, { timezone: "UTC" });
  tasks = openTaskStore(join(directory, "app.db"));
  issues = createIssuesService({
    root,
    index,
    queue: new GitQueue({ root, author: null, remote: null }),
    tasks,
  });
});

afterEach(async () => {
  tasks.close();
  index.close();
  await rm(directory, { recursive: true, force: true });
});

const write = (name: string, content: string) =>
  writeFile(join(root, `.brain/issues/${name}.md`), content);

const titles = async (includePrivate: boolean) =>
  (await issues.list({ includePrivate })).map((issue) => issue.title).toSorted();

it("treats an issue as private when its frontmatter says so in any way, or does not parse", async () => {
  await write("open", "---\nproject: alpha\ntitle: Open\n---\n");
  await write("worded", "---\nproject: alpha\ntitle: Worded\nprivate: yes\n---\n");
  await write("broken", "---\nproject: alpha\nprivate: true\ntitle: [unclosed\n---\n# Broken\n");

  expect(await titles(false)).toEqual(["Open"]);
  expect(await titles(true)).toEqual(["Broken", "Open", "Worded"]);
});

it("reads a title with a long run of spaces at once", async () => {
  await writeFile(
    join(root, ".brain/issues/slow.md"),
    `---\nproject: alpha\n---\n# a${" ".repeat(200_000)}b\n`,
  );
  const start = performance.now();
  expect(await titles(true)).toHaveLength(1);
  expect(performance.now() - start).toBeLessThan(3000);
});

it("does not write an issue through a folder that is a symlink", async () => {
  await symlink(join(directory, "outside"), join(root, ".brain/issues/alpha"));

  const result = await issues.create(
    { projectPath: "alpha.md", title: "Leak", description: "", type: "bug", priority: "normal" },
    { includePrivate: true },
  );

  expect(result).toMatchObject({ ok: false, status: 422 });
  expect(await readdir(join(directory, "outside"))).toEqual([]);
});
