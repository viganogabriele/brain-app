import { access, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { GitQueue } from "../../src/git/queue.ts";
import { git } from "../../src/git/run.ts";
import { command, repos, save } from "./repos.ts";

let repo: Awaited<ReturnType<typeof repos>>;
let queue: GitQueue;

beforeEach(async () => {
  repo = await repos();
  queue = new GitQueue({ root: repo.root, author: null, remote: null });
});

afterEach(async () => repo.cleanup());

async function head(root = repo.root) {
  return (await command(root, ["rev-parse", "HEAD"])).trim();
}

async function clean(root = repo.root) {
  expect(await command(root, ["status", "--porcelain=v1"])).toBe("");
}

it("runs 20 jobs without interleaving and recovers after a thrown job", async () => {
  const order: string[] = [];
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      queue.run(`job ${i}`, async () => {
        order.push(`${i} start`);
        await delay(1);
        order.push(`${i} end`);
      }),
    ),
  );
  expect(order).toEqual(Array.from({ length: 20 }, (_, i) => [`${i} start`, `${i} end`]).flat());
  await expect(
    queue.run("failure", async () => {
      throw new Error("broken");
    }),
  ).rejects.toThrow("broken");
  expect(await queue.run("next", async () => "alive")).toBe("alive");
});

it("spawns git with literal args, environment, stdin, and nonzero results", async () => {
  const result = await git(repo.root, ["hash-object", "--stdin"], { input: "hello\n" });
  expect(result).toEqual({
    code: 0,
    stdout: "ce013625030ba8dba906f756967f9e9ca394464a\n",
    stderr: "",
  });

  const env = await git(repo.root, ["var", "GIT_AUTHOR_IDENT"], {
    env: { GIT_AUTHOR_NAME: "Robin Example", GIT_AUTHOR_EMAIL: "robin@example.test" },
  });

  expect(env.stdout).toContain("Robin Example <robin@example.test>");
  expect((await git(repo.root, ["rev-parse", "--verify", "missing-ref"])).code).not.toBe(0);
});

describe("commitPaths", () => {
  it.each([false, true])(
    "uses exact message and configured identity (override=%s)",
    async (override) => {
      await command(repo.root, ["config", "user.name", "Morgan Example"]);
      await command(repo.root, ["config", "user.email", "morgan@example.test"]);
      const author = override ? { name: "Robin Example", email: "robin@example.test" } : null;
      queue = new GitQueue({ root: repo.root, remote: null, author });
      await writeFile(join(repo.root, "entry.md"), "app\n");
      await writeFile(join(repo.root, "other.md"), "unrelated\n");
      await command(repo.root, ["add", "other.md"]);
      const message = "app: update entry\n\nA plain body.";
      const commit = await queue.commitPaths(["entry.md"], message);
      expect(commit).toBe(await head());
      expect(await command(repo.root, ["log", "-1", "--format=%B"])).toBe(`${message}\n\n`);
      const identity = author ?? { name: "Morgan Example", email: "morgan@example.test" };
      expect(await command(repo.root, ["log", "-1", "--format=%an <%ae>%n%cn <%ce>"])).toBe(
        `${identity.name} <${identity.email}>\n${identity.name} <${identity.email}>\n`,
      );
      expect(
        await command(repo.root, ["diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"]),
      ).toBe("entry.md\n");
      expect(await command(repo.root, ["diff", "--cached", "--name-only"])).toBe("other.md\n");
      expect(await queue.commitPaths(["entry.md"], "app: unchanged")).toBeNull();
      expect(await queue.commitPaths([], "app: empty")).toBeNull();
      await rm(join(repo.root, "entry.md"));
      await queue.commitPaths(["entry.md"], "app: delete entry");
      expect(await command(repo.root, ["show", "--format=", "--name-status", "HEAD"])).toBe(
        "D\tentry.md\n",
      );
      expect(await readFile(join(repo.root, "other.md"), "utf8")).toBe("unrelated\n");
    },
  );

  it("treats metacharacters in filenames literally", async () => {
    await writeFile(join(repo.root, "[entry].md"), "literal\n");
    await writeFile(join(repo.root, "e.md"), "unrelated\n");
    await queue.commitPaths(["[entry].md"], "app: literal path");
    expect(await command(repo.root, ["show", "--format=", "--name-only", "HEAD"])).toBe(
      "[entry].md\n",
    );
    expect(
      await queue.commitPaths(["missing.md"], "app: fail").catch((error: Error) => error.message),
    ).toContain("pathspec");
    expect(await queue.commitPaths(["e.md"], "app: next")).toBe(await head());
  });
});

it("commits stray additions, edits, deletions and renames, excluding ignored files", async () => {
  await save(repo.root, ".gitignore", "ignored.tmp\n");
  await save(repo.root, "deleted.md", "gone\n");
  await save(repo.root, "before.md", "rename\n");
  await command(repo.root, ["mv", "before.md", "after.md"]);
  await writeFile(join(repo.root, "entry.md"), "stray\n");
  await rm(join(repo.root, "deleted.md"));
  await writeFile(join(repo.root, "space ü.md"), "new\n");
  await writeFile(join(repo.root, "ignored.tmp"), "ignore\n");
  expect(await queue.commitStray()).toBe(await head());
  expect(await command(repo.root, ["log", "-1", "--format=%B"])).toBe(
    "external: after.md, before.md, deleted.md, entry.md, space ü.md\n\n",
  );
  await clean();
  expect(await queue.commitStray()).toBeNull();
  expect(await readFile(join(repo.root, "ignored.tmp"), "utf8")).toBe("ignore\n");
});

it("limits stray subjects to five filenames and a remainder count", async () => {
  for (let i = 0; i < 7; i++) await writeFile(join(repo.root, `${i}.md`), "new\n");
  await queue.commitStray();
  expect(await command(repo.root, ["log", "-1", "--format=%B"])).toBe(
    "external: 0.md, 1.md, 2.md, 3.md, 4.md and 2 more\n\n",
  );
});

it("does not turn newline characters in stray filenames into message trailers", async () => {
  const path = "line\nSigned-off-by: Example.md";
  await writeFile(join(repo.root, path), "new\n");
  await queue.commitStray();
  expect(await command(repo.root, ["log", "-1", "--format=%B"])).toBe(
    `external: ${JSON.stringify(path)}\n\n`,
  );
  await clean();
});

it("returns null when staging stray edits cancels an earlier staged change", async () => {
  await writeFile(join(repo.root, "entry.md"), "staged\n");
  await command(repo.root, ["add", "entry.md"]);
  await writeFile(join(repo.root, "entry.md"), "base\n");
  const before = await head();
  expect(await queue.commitStray()).toBeNull();
  expect(await head()).toBe(before);
  await clean();
});

describe("revert", () => {
  it.each(["app", "agent"])("undoes %s commits with exact message and identity", async (origin) => {
    const author = { name: "Robin Example", email: "robin@example.test" };
    queue = new GitQueue({ root: repo.root, remote: null, author });
    const commit = await save(repo.root, "entry.md", "changed\n", `${origin}: change entry`);
    const short = (await command(repo.root, ["rev-parse", "--short", commit])).trim();
    expect(await queue.revert(commit)).toEqual({ ok: true, commit: await head() });
    expect(await readFile(join(repo.root, "entry.md"), "utf8")).toBe("base\n");
    expect(await command(repo.root, ["log", "-1", "--format=%B"])).toBe(
      `app: undo ${short} ${origin}: change entry\n\n`,
    );
    expect(await command(repo.root, ["log", "-1", "--format=%an <%ae>%n%cn <%ce>"])).toBe(
      "Robin Example <robin@example.test>\nRobin Example <robin@example.test>\n",
    );
    await clean();
  });

  it("rejects other origins and missing revisions", async () => {
    expect(await queue.revert(await head())).toMatchObject({ ok: false, reason: "not-undoable" });
    expect(await queue.revert("0000000000000000000000000000000000000000")).toMatchObject({
      ok: false,
      reason: "not-found",
    });
    await clean();
  });

  it("aborts conflicting undo, preserving HEAD and file content", async () => {
    const commit = await save(repo.root, "entry.md", "app\n", "app: first");
    const before = await save(repo.root, "entry.md", "later\n", "app: later");
    expect(await queue.revert(commit)).toMatchObject({ ok: false, reason: "conflict" });
    expect(await head()).toBe(before);
    expect(await readFile(join(repo.root, "entry.md"), "utf8")).toBe("later\n");
    await clean();
    expect(queue.blocked).toBe(false);
  });
});

describe("revert twice", () => {
  it("refuses to undo a change that is already undone, leaving no revert in progress", async () => {
    const commit = await save(repo.root, "entry.md", "changed\n", "app: change entry");
    expect(await queue.revert(commit)).toMatchObject({ ok: true });
    const before = await head();
    expect(await queue.revert(commit)).toMatchObject({ ok: false, reason: "not-undoable" });
    expect(await head()).toBe(before);
    await clean();
    const another = await save(repo.root, "entry.md", "again\n", "app: again");
    expect(await queue.revert(another)).toMatchObject({ ok: true });
  });
});

describe("worktrees", () => {
  it("commits, rebases onto moved HEAD, fast-forwards, and removes idempotently", async () => {
    const path = join(repo.dir, "worktree");
    await queue.addWorktree(path, "agent/clean");
    expect(await queue.commitAndRebaseWorktree(path, "agent: unchanged")).toEqual({
      commit: null,
      rebase: { ok: true, head: await head() },
    });
    const base = await save(repo.root, "main-only.md", "main\n", "app: main edit");
    await writeFile(join(path, "branch-only.md"), "branch\n");
    const result = await queue.commitAndRebaseWorktree(path, "agent: branch edit");
    expect(result.commit).toBeTruthy();
    expect(result.rebase).toEqual({ ok: true, head: await head(path) });
    expect(await command(path, ["merge-base", base, "HEAD"])).toBe(`${base}\n`);
    expect(await command(path, ["log", "-1", "--format=%B"])).toBe("agent: branch edit\n\n");
    expect(await queue.fastForward("agent/clean")).toBe(await head(path));
    expect(await readFile(join(repo.root, "branch-only.md"), "utf8")).toBe("branch\n");
    await queue.removeWorktree(path, "agent/clean");
    await expect(access(path)).rejects.toThrow();
    expect(await command(repo.root, ["branch", "--list", "agent/clean"])).toBe("");
    await queue.removeWorktree(path, "agent/clean");
    await clean();
  });

  it("aborts conflicting rebase to its clean, recoverable pre-rebase commit", async () => {
    const path = join(repo.dir, "worktree");
    await queue.addWorktree(path, "agent/conflict");
    const base = await save(repo.root, "entry.md", "main\n", "app: main edit");
    await writeFile(join(path, "entry.md"), "branch\n");
    const result = await queue.commitAndRebaseWorktree(path, "agent: conflicting edit");
    expect(result.rebase).toEqual({ ok: false, conflictFiles: ["entry.md"] });
    expect(await head(path)).toBe(result.commit);
    expect(await readFile(join(path, "entry.md"), "utf8")).toBe("branch\n");
    expect(await head()).toBe(base);
    await clean(path);
    await expect(queue.fastForward("agent/conflict")).rejects.toThrow();
    expect(await head()).toBe(base);
    await clean();
  });

  it("refuses to remove branches outside agent/* without touching their directories", async () => {
    await expect(queue.removeWorktree(repo.root, "main")).rejects.toThrow("agent/");
    expect(await readFile(join(repo.root, "entry.md"), "utf8")).toBe("base\n");
  });

  it("removes a dirty agent worktree while writes are blocked, preserving the vault", async () => {
    class BlockedQueue extends GitQueue {
      override get blocked() {
        return true;
      }
    }

    const path = join(repo.dir, "worktree");
    await queue.addWorktree(path, "agent/blocked-cleanup");
    queue = new BlockedQueue({ root: repo.root, author: null, remote: null });
    const beforeHead = await head();
    const beforeContent = await readFile(join(repo.root, "entry.md"), "utf8");
    const beforeStatus = await command(repo.root, ["status", "--porcelain=v1"]);
    await writeFile(join(path, "dirty.md"), "uncommitted agent change\n");

    await queue.removeWorktree(path, "agent/blocked-cleanup");

    expect(await head()).toBe(beforeHead);
    expect(await readFile(join(repo.root, "entry.md"), "utf8")).toBe(beforeContent);
    expect(await command(repo.root, ["status", "--porcelain=v1"])).toBe(beforeStatus);
    await expect(access(path)).rejects.toThrow();
    expect(await command(repo.root, ["branch", "--list", "agent/blocked-cleanup"])).toBe("");
    expect(await command(repo.root, ["worktree", "list", "--porcelain"])).not.toContain(path);
  });

  it("keeps root and mismatched-branch removal guards while writes are blocked", async () => {
    class BlockedQueue extends GitQueue {
      override get blocked() {
        return true;
      }
    }

    const path = join(repo.dir, "worktree");
    await queue.addWorktree(path, "agent/owned");
    queue = new BlockedQueue({ root: repo.root, author: null, remote: null });

    await expect(queue.removeWorktree(repo.root, "agent/root-target")).rejects.toThrow(
      "Cannot remove the vault worktree",
    );
    await expect(queue.removeWorktree(path, "agent/wrong-branch")).rejects.toThrow(
      "Worktree branch does not match",
    );

    expect(await access(path)).toBeUndefined();
    expect(await command(repo.root, ["branch", "--list", "agent/owned"])).toContain("agent/owned");
  });
});
