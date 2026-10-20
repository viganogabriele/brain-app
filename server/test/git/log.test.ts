import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { CommitSchema } from "@brain/shared";
import { expect, it } from "vite-plus/test";
import { originOf, readLog } from "../../src/git/log.ts";

const run = promisify(execFile);

it("reads ordered commits, literal file paths, origins, limits and undoability", async () => {
  const root = await mkdtemp(join(tmpdir(), "brain-log-"));
  const git = (args: string[]) => run("git", args, { cwd: root });

  try {
    expect(await readLog(root, { limit: 10 })).toEqual([]);
    await git(["init", "-b", "main"]);
    expect(await readLog(root, { limit: 10 })).toEqual([]);
    const subjects = ["app: first", "agent: second", "sync: third", "external: fourth", "plain"];

    for (const [i, subject] of subjects.entries()) {
      const path = i % 2 ? "space ü.md" : "one.md";
      await writeFile(join(root, path), subject);
      await git(["add", "-A"]);
      await git(["commit", "-m", subject]);
    }

    const commits = CommitSchema.array().parse(await readLog(root, { limit: 10 }));
    expect(commits.map((commit) => commit.subject)).toEqual(subjects.toReversed());
    expect(commits.map((commit) => commit.origin)).toEqual([
      "other",
      "external",
      "sync",
      "agent",
      "app",
    ]);
    expect(commits.map((commit) => commit.undoable)).toEqual([false, false, false, true, true]);
    expect(commits.map((commit) => commit.files)).toEqual([
      ["one.md"],
      ["space ü.md"],
      ["one.md"],
      ["space ü.md"],
      ["one.md"],
    ]);
    expect(
      commits.every(
        (commit) =>
          commit.hash.startsWith(commit.shortHash) && Number.isFinite(Date.parse(commit.date)),
      ),
    ).toBe(true);
    expect(await readLog(root, { limit: 2 })).toEqual(commits.slice(0, 2));
    expect(
      (await readLog(root, { path: "space ü.md", limit: 10 })).map((commit) => commit.subject),
    ).toEqual(["external: fourth", "agent: second"]);
    expect(originOf("App: uppercase")).toBe("other");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
