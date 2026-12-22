import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { SyncStatus } from "@brain/shared";
import type { SyncStatusSource } from "../sync/status.ts";
import { originOf } from "./log.ts";
import { git } from "./run.ts";
import type { GitResult } from "./run.ts";

export interface GitQueueOptions {
  root: string;
  author: { name: string; email: string } | null;
  remote: string | null;
}

export type RevertResult =
  | { ok: true; commit: string }
  | { ok: false; reason: "conflict" | "not-found" | "not-undoable"; message: string };

export type RebaseResult = { ok: true; head: string } | { ok: false; conflictFiles: string[] };

export interface GitQueueTransaction {
  git(args: string[]): Promise<string>;
  commitPaths(paths: string[], message: string): Promise<string | null>;
}

function failure(result: GitResult): Error {
  const refused = /transport '([^']*)' not allowed/.exec(result.stderr)?.[1];

  if (refused !== undefined)
    return new Error(
      `The vault's remote uses ${refused}, which the app does not allow. Give it an ssh, https or file address with: git remote set-url`,
    );

  return new Error(`git failed (${result.code}): ${result.stderr.trim() || result.stdout.trim()}`);
}

function changedPaths(porcelain: string): string[] {
  const entries = porcelain.split("\0");
  const paths = new Set<string>();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];

    if (!entry) continue;
    paths.add(entry.slice(3));

    if (entry.slice(0, 2).includes("R") || entry.slice(0, 2).includes("C")) {
      const original = entries[++i];

      if (original) paths.add(original);
    }
  }

  return [...paths].toSorted();
}

export class GitQueue implements SyncStatusSource {
  private pending: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<(status: SyncStatus) => void>();
  private readonly root: string;
  private readonly options: GitQueueOptions;
  private readonly identity: NodeJS.ProcessEnv;
  private remoteHead: string | null = null;
  private current: SyncStatus;
  private conflicted = false;

  constructor(options: GitQueueOptions) {
    this.options = options;
    this.root = resolve(options.root);
    this.identity = options.author
      ? {
          GIT_AUTHOR_NAME: options.author.name,
          GIT_AUTHOR_EMAIL: options.author.email,
          GIT_COMMITTER_NAME: options.author.name,
          GIT_COMMITTER_EMAIL: options.author.email,
        }
      : {};
    this.current = {
      state: options.remote ? "idle" : "local",
      remote: options.remote !== null,
      lastPullAt: null,
      lastPushAt: null,
      ahead: 0,
      conflictFiles: [],
      message: null,
    };
    void this.run("initial status", () => this.refreshAhead()).catch(() => {});
  }

  run<T>(_label: string, fn: () => Promise<T>): Promise<T> {
    const job = this.pending.then(fn);
    this.pending = job.then(
      () => {},
      () => {},
    );

    return job;
  }

  status(): SyncStatus {
    return { ...this.current, conflictFiles: [...this.current.conflictFiles] };
  }

  get(): SyncStatus {
    return this.status();
  }

  onStatus(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  get blocked(): boolean {
    return this.conflicted;
  }

  commitPaths(paths: string[], message: string): Promise<string | null> {
    return this.run("commit paths", () => this.commitPathsNow(paths, message));
  }

  runAtomic<T>(label: string, job: (transaction: GitQueueTransaction) => Promise<T>): Promise<T> {
    return this.run(label, async () => {
      this.assertWritable();

      return job({
        git: async (args) => this.checked(this.root, args),
        commitPaths: (paths, message) => this.commitPathsNow(paths, message),
      });
    });
  }

  commitStray(): Promise<string | null> {
    return this.run("commit stray", async () => {
      this.assertWritable();

      if (await this.operationInProgress()) return null;

      const paths = changedPaths(
        await this.checked(this.root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]),
      );

      if (!paths.length) return null;

      const names = paths
        .slice(0, 5)
        .map((path) => (path.includes("\n") || path.includes("\r") ? JSON.stringify(path) : path))
        .join(", ");

      const suffix = paths.length > 5 ? ` and ${paths.length - 5} more` : "";
      const commit = await this.commitAll(this.root, `external: ${names}${suffix}`);
      await this.refreshAhead();

      return commit;
    });
  }

  revert(commit: string): Promise<RevertResult> {
    return this.run("revert", async () => {
      this.assertWritable();

      const revision = await this.execute(this.root, [
        "rev-parse",
        "--verify",
        "--end-of-options",
        `${commit}^{commit}`,
      ]);

      if (revision.code !== 0)
        return { ok: false, reason: "not-found", message: failure(revision).message };
      const hash = revision.stdout.trim();
      const subject = (await this.checked(this.root, ["log", "-1", "--format=%s", hash])).trimEnd();
      const origin = originOf(subject);

      if (origin !== "app" && origin !== "agent")
        return {
          ok: false,
          reason: "not-undoable",
          message: "Only app and agent commits can be undone",
        };
      await this.assertClean(this.root);
      const result = await this.execute(this.root, ["revert", "--no-edit", "--no-commit", hash]);

      if (result.code !== 0) {
        await this.execute(this.root, ["revert", "--abort"]);
        await this.assertClean(this.root);

        return { ok: false, reason: "conflict", message: failure(result).message };
      }

      const staged = await this.execute(this.root, ["diff", "--cached", "--quiet"]);

      if (staged.code === 0) {
        await this.execute(this.root, ["revert", "--quit"]);
        await this.assertClean(this.root);

        return { ok: false, reason: "not-undoable", message: "Nothing to undo: already undone" };
      }

      if (staged.code !== 1) throw failure(staged);
      const short = (await this.checked(this.root, ["rev-parse", "--short", hash])).trim();
      await this.checked(this.root, [
        "commit",
        "--cleanup=verbatim",
        "-m",
        `app: undo ${short} ${subject}`,
      ]);
      const reverted = await this.head(this.root);
      await this.refreshAhead();

      return { ok: true, commit: reverted };
    });
  }

  addWorktree(path: string, branch: string): Promise<void> {
    return this.run("add worktree", async () => {
      this.assertWritable();
      this.assertAgentBranch(branch);
      await this.checked(this.root, ["worktree", "add", "-b", branch, "--", resolve(path), "HEAD"]);
    });
  }

  removeWorktree(path: string, branch: string): Promise<void> {
    return this.run("remove worktree", async () => {
      this.assertAgentBranch(branch);
      const target = resolve(path);

      if (target === this.root) throw new Error("Cannot remove the vault worktree");
      await this.checked(this.root, ["worktree", "prune"]);
      const worktrees = await this.checked(this.root, ["worktree", "list", "--porcelain", "-z"]);

      const record = worktrees
        .split("\0\0")
        .find((entry) => entry.split("\0").includes(`worktree ${target}`));

      if (record) {
        if (!record.split("\0").includes(`branch refs/heads/${branch}`))
          throw new Error("Worktree branch does not match");
        await this.checked(this.root, ["worktree", "remove", "--force", "--", target]);
      }

      const exists = await this.execute(this.root, [
        "show-ref",
        "--verify",
        "--quiet",
        `refs/heads/${branch}`,
      ]);

      if (exists.code === 0) await this.checked(this.root, ["branch", "-D", "--", branch]);
      else if (exists.code !== 1) throw failure(exists);
    });
  }

  commitAndRebaseWorktree(
    worktree: string,
    message: string,
  ): Promise<{ commit: string | null; rebase: RebaseResult }> {
    return this.run("commit and rebase worktree", async () => {
      this.assertWritable();
      const commit = await this.commitAll(worktree, message);
      const target = await this.head(this.root);

      const result = await this.execute(worktree, [
        "-c",
        "rebase.autoStash=false",
        "rebase",
        "--no-autostash",
        target,
      ]);

      if (result.code !== 0) {
        const conflictFiles = await this.conflicts(worktree);
        await this.checked(worktree, ["rebase", "--abort"]);

        return { commit, rebase: { ok: false, conflictFiles } };
      }

      return { commit, rebase: { ok: true, head: await this.head(worktree) } };
    });
  }

  squashWorktree(worktree: string, message: string): Promise<string | null> {
    return this.run("squash worktree", async () => {
      this.assertWritable();

      const base = (
        await this.checked(worktree, ["merge-base", await this.head(this.root), "HEAD"])
      ).trim();

      const count = Number(
        (await this.checked(worktree, ["rev-list", "--count", `${base}..HEAD`])).trim(),
      );

      if (count < 1) return null;
      await this.checked(worktree, ["reset", "--soft", base]);
      const staged = await this.execute(worktree, ["diff", "--cached", "--quiet"]);

      if (staged.code === 0) return null;

      if (staged.code !== 1) throw failure(staged);
      await this.checked(worktree, ["commit", "--cleanup=verbatim", "-m", message]);

      return this.head(worktree);
    });
  }

  fastForward(branch: string): Promise<string> {
    return this.run("fast forward", async () => {
      this.assertWritable();
      await this.assertClean(this.root);

      const target = (
        await this.checked(this.root, [
          "rev-parse",
          "--verify",
          "--end-of-options",
          `${branch}^{commit}`,
        ])
      ).trim();

      await this.checked(this.root, ["merge", "--ff-only", target]);
      const head = await this.head(this.root);
      await this.refreshAhead();

      return head;
    });
  }

  pull(): Promise<{ ok: boolean }> {
    return this.run("pull", async () => {
      const remote = this.options.remote;

      if (await this.operationInProgress()) {
        this.conflicted = true;
        this.update({
          state: "conflict",
          message: "Manual merge or rebase in progress",
          conflictFiles: await this.conflicts(this.root),
        });

        return { ok: false };
      }

      if (remote === null) {
        this.conflicted = false;
        this.update({ state: "local", conflictFiles: [], message: null });

        return { ok: true };
      }

      this.update({ state: "syncing" });

      try {
        return await this.pullFrom(remote);
      } catch (error) {
        const failed = error instanceof Error ? error : new Error(String(error));
        this.settleAfterThrow(failed);

        throw failed;
      }
    });
  }

  private async pullFrom(remote: string): Promise<{ ok: boolean }> {
    if (await this.operationInProgress()) {
      this.conflicted = true;
      this.update({
        state: "conflict",
        message: "Manual merge or rebase in progress",
        conflictFiles: await this.conflicts(this.root),
      });

      return { ok: false };
    }

    const branch = await this.branch();
    let startedRebase = false;

    const fetched = await this.execute(this.root, ["fetch", "--no-tags", "--", remote, branch]);
    let result = fetched;

    if (fetched.code === 0) {
      // Already containing the remote tip (e.g. after the user merged a conflict by hand): nothing to
      // rebase. Otherwise rebase, keeping merge commits so a hand resolution is never replayed away.
      const contained = await this.execute(this.root, [
        "merge-base",
        "--is-ancestor",
        "FETCH_HEAD",
        "HEAD",
      ]);

      if (contained.code !== 0) {
        startedRebase = true;
        result = await this.execute(this.root, [
          "-c",
          "rebase.autoStash=false",
          "rebase",
          "--rebase-merges",
          "--no-autostash",
          "FETCH_HEAD",
        ]);
      }
    }

    if (result.code !== 0 && !result.stderr.includes("couldn't find remote ref")) {
      const conflictFiles = await this.conflicts(this.root);
      const abort = startedRebase ? await this.execute(this.root, ["rebase", "--abort"]) : null;

      // Only a real merge conflict blocks writes; an unreachable remote must not lock the vault.
      if (conflictFiles.length > 0 || abort?.code === 0) this.conflicted = true;
      await this.rememberFetch();
      await this.refreshAhead();
      this.update({
        state: this.conflicted ? "conflict" : "error",
        conflictFiles: conflictFiles.length > 0 ? conflictFiles : this.current.conflictFiles,
        message: failure(result).message,
      });

      return { ok: false };
    }

    if (result.code === 0) await this.rememberFetch();
    await this.refreshAhead();
    this.conflicted = false;
    this.update({
      state: "idle",
      conflictFiles: [],
      message: null,
      lastPullAt: new Date().toISOString(),
    });

    return { ok: true };
  }

  push(): Promise<{ ok: boolean }> {
    return this.run("push", async () => {
      const remote = this.options.remote;

      if (remote === null) return { ok: true };

      if (this.blocked) return { ok: false };
      this.update({ state: "syncing", message: null });

      try {
        return await this.pushTo(remote);
      } catch (error) {
        const failed = error instanceof Error ? error : new Error(String(error));
        this.settleAfterThrow(failed);

        throw failed;
      }
    });
  }

  private async pushTo(remote: string): Promise<{ ok: boolean }> {
    const branch = await this.branch();
    let result: GitResult | null = null;

    for (const backoff of [0, 1000, 3000]) {
      if (backoff) await delay(backoff);
      result = await this.execute(this.root, ["push", "--", remote, `HEAD:refs/heads/${branch}`]);

      if (result.code === 0) {
        this.remoteHead = await this.head(this.root);
        await this.refreshAhead();
        this.update({ state: "idle", message: null, lastPushAt: new Date().toISOString() });

        return { ok: true };
      }

      if (/non-fast-forward|fetch first|\[rejected\]/i.test(result.stderr)) break;
    }

    await this.refreshAhead();
    this.update({ state: "error", message: result ? failure(result).message : "Push failed" });

    return { ok: false };
  }

  private async operationInProgress(): Promise<boolean> {
    // REBASE_HEAD can remain after a successful rebase; the state directories track active rebases.
    for (const name of ["MERGE_HEAD", "rebase-merge", "rebase-apply"]) {
      const path = (await this.checked(this.root, ["rev-parse", "--git-path", name])).trim();

      if (existsSync(resolve(this.root, path))) return true;
    }

    return false;
  }

  private execute(root: string, args: string[]): Promise<GitResult> {
    return git(root, ["--literal-pathspecs", ...args], { env: this.identity });
  }

  private async checked(root: string, args: string[]): Promise<string> {
    const result = await this.execute(root, args);

    if (result.code !== 0) throw failure(result);

    return result.stdout;
  }

  private async head(root: string): Promise<string> {
    return (await this.checked(root, ["rev-parse", "HEAD"])).trim();
  }

  private async branch(): Promise<string> {
    return (await this.checked(this.root, ["symbolic-ref", "--short", "HEAD"])).trim();
  }

  private async conflicts(root: string): Promise<string[]> {
    return (await this.checked(root, ["diff", "--name-only", "--diff-filter=U", "-z"]))
      .split("\0")
      .filter(Boolean);
  }

  private async assertClean(root: string): Promise<void> {
    if ((await this.checked(root, ["status", "--porcelain=v1", "-z"])).length)
      throw new Error("Commit uncommitted changes before this operation");
  }

  private assertWritable(): void {
    if (this.blocked)
      throw Object.assign(new Error("Git sync conflict: resolve it and pull before writing"), {
        status: 423,
      });
  }

  private assertAgentBranch(branch: string): void {
    if (!branch.startsWith("agent/")) throw new Error("Worktree branches must start with agent/");
  }

  private async commitAll(root: string, message: string): Promise<string | null> {
    if (!(await this.checked(root, ["status", "--porcelain=v1", "-z"])).length) return null;
    await this.checked(root, ["add", "-A"]);
    const diff = await this.execute(root, ["diff", "--cached", "--quiet"]);

    if (diff.code === 0) return null;

    if (diff.code !== 1) throw failure(diff);
    await this.checked(root, ["commit", "--cleanup=verbatim", "-m", message]);

    return this.head(root);
  }

  private async commitPathsNow(paths: string[], message: string): Promise<string | null> {
    this.assertWritable();

    if (!paths.length) return null;
    await this.checked(this.root, ["add", "-A", "--", ...paths]);
    const diff = await this.execute(this.root, ["diff", "--cached", "--quiet", "--", ...paths]);

    if (diff.code === 0) return null;

    if (diff.code !== 1) throw failure(diff);
    await this.checked(this.root, [
      "commit",
      "--only",
      "--cleanup=verbatim",
      "-m",
      message,
      "--",
      ...paths,
    ]);
    const commit = await this.head(this.root);
    await this.refreshAhead();

    return commit;
  }

  private async rememberFetch(): Promise<void> {
    const fetched = await this.execute(this.root, ["rev-parse", "--verify", "FETCH_HEAD"]);

    if (fetched.code === 0) this.remoteHead = fetched.stdout.trim();
  }

  private async refreshAhead(): Promise<void> {
    const remote = this.options.remote;

    if (remote === null) return;
    let target = this.remoteHead;

    if (target === null) {
      const branch = await this.branch();

      const upstream = await this.execute(this.root, [
        "rev-parse",
        "--verify",
        `refs/remotes/${remote}/${branch}`,
      ]);

      if (upstream.code === 0) target = upstream.stdout.trim();
      else {
        const advertised = await this.execute(this.root, [
          "ls-remote",
          "--exit-code",
          "--",
          remote,
          `refs/heads/${branch}`,
        ]);

        if (advertised.code === 0) target = advertised.stdout.split("\t")[0] ?? null;
        else if (advertised.code === 2) {
          await this.countAhead();

          return;
        }
      }

      this.remoteHead = target;
    }

    if (target === null) return;
    let count = await this.execute(this.root, ["rev-list", "--count", `${target}..HEAD`]);

    if (count.code !== 0) {
      const fetched = await this.execute(this.root, [
        "fetch",
        "--no-tags",
        "--no-write-fetch-head",
        "--",
        remote,
        await this.branch(),
      ]);

      if (fetched.code === 0)
        count = await this.execute(this.root, ["rev-list", "--count", `${target}..HEAD`]);
    }

    if (count.code === 0) this.update({ ahead: Number(count.stdout.trim()) });
  }

  private async countAhead(): Promise<void> {
    const count = await this.execute(this.root, ["rev-list", "--count", "HEAD"]);

    if (count.code === 0) this.update({ ahead: Number(count.stdout.trim()) });
  }

  private settleAfterThrow(error: Error): void {
    this.update({
      state: this.conflicted ? "conflict" : "error",
      message: error.message,
    });
  }

  private update(patch: Partial<SyncStatus>): void {
    this.current = { ...this.current, ...patch };

    for (const listener of this.listeners) {
      try {
        listener(this.status());
      } catch (error) {
        console.error("Sync status listener failed", error);
      }
    }
  }
}
