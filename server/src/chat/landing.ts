import { z } from "zod";
import type { ChangeSummary, FileChange, FileDiff, Problem, Run } from "@brain/shared";
import type { Config } from "../config.ts";
import type { GitQueue } from "../git/queue.ts";
import { git } from "../git/run.ts";
import type { VaultIndex } from "../index/vault-index.ts";
import { compileRules } from "../vault/globs.ts";

export const MAX_AUTO_FILES = 5;
export const BLOCKED_REASON = "sync conflict: writes are stopped";

const ATTEMPTS = 3;

export interface LandingDeps {
  config: Config;
  queue: GitQueue;
  index: VaultIndex;
  openWorktreeIndex: (root: string) => Promise<VaultIndex>;
}

export interface LandRequest {
  worktree: string;
  branch: string;
  /** Commit message for whatever the agent left uncommitted. */
  message: string;
  /** The user approved the change: only a rebase conflict or a sync stop keeps it in review. */
  approved: boolean;
  /** The reasons the user saw and approved; kept on the change card. */
  approvedReasons: string[];
}

export type LandingResult =
  | { kind: "no_changes" }
  | { kind: "applied"; change: ChangeSummary }
  | { kind: "needs_review"; change: ChangeSummary };

export function isSyncBlocked(error: Error): boolean {
  return z.object({ status: z.literal(423) }).safeParse(error).success;
}

async function output(cwd: string, args: string[]): Promise<string> {
  const result = await git(cwd, ["--literal-pathspecs", ...args]);

  if (result.code !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr.trim()}`);

  return result.stdout;
}

async function mergeBase(root: string, worktree: string): Promise<string> {
  const head = (await output(root, ["rev-parse", "HEAD"])).trim();

  return (await output(worktree, ["merge-base", head, "HEAD"])).trim();
}

interface NameStatus {
  code: string;
  path: string;
  oldPath: string | null;
}

function parseNameStatus(raw: string): NameStatus[] {
  const tokens = raw.split("\0");
  const entries: NameStatus[] = [];

  for (let at = 0; at < tokens.length;) {
    const code = tokens[at++];

    if (!code) continue;

    if (code.startsWith("R") || code.startsWith("C")) {
      const oldPath = tokens[at++] ?? "";
      entries.push({ code: code.slice(0, 1), path: tokens[at++] ?? "", oldPath });
    } else entries.push({ code: code.slice(0, 1), path: tokens[at++] ?? "", oldPath: null });
  }

  return entries;
}

function parseNumstat(raw: string): Map<string, { additions: number; deletions: number }> {
  const tokens = raw.split("\0");
  const stats = new Map<string, { additions: number; deletions: number }>();

  for (let at = 0; at < tokens.length;) {
    const token = tokens[at++];

    if (!token) continue;
    const [added, removed, inline] = token.split("\t");
    const additions = Number(added) || 0;
    const deletions = Number(removed) || 0;

    if (inline === "") {
      at++;
      stats.set(tokens[at++] ?? "", { additions, deletions });
    } else stats.set(inline ?? "", { additions, deletions });
  }

  return stats;
}

const STATUS = {
  A: "added",
  D: "deleted",
  R: "renamed",
} as const;

function fileStatus(code: string): FileChange["status"] {
  return code === "A" || code === "D" || code === "R" ? STATUS[code] : "modified";
}

async function changedFiles(worktree: string, base: string): Promise<FileChange[]> {
  const [names, numbers] = await Promise.all([
    output(worktree, ["diff", "-z", "-M", "--name-status", base, "HEAD"]),
    output(worktree, ["diff", "-z", "-M", "--numstat", base, "HEAD"]),
  ]);

  const stats = parseNumstat(numbers);

  return parseNameStatus(names).map((entry) => ({
    path: entry.path,
    status: fileStatus(entry.code),
    oldPath: entry.oldPath,
    additions: stats.get(entry.path)?.additions ?? 0,
    deletions: stats.get(entry.path)?.deletions ?? 0,
  }));
}

function summary(
  files: FileChange[],
  newProblems: Problem[],
  reviewReasons: string[],
  commit: string | null,
): ChangeSummary {
  return {
    files,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
    newProblems,
    reviewReasons,
    commit,
    undoCommit: null,
  };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function reasonsFor(
  deps: LandingDeps,
  files: FileChange[],
  conflicts: string[] | null,
  newProblems: Problem[],
): string[] {
  const rules = compileRules(deps.index.model.rules);
  const reasons: string[] = [];

  if (conflicts) reasons.push(`conflicts with changes made meanwhile: ${conflicts.join(", ")}`);

  if (newProblems.length) reasons.push(`check found ${plural(newProblems.length, "new problem")}`);

  for (const file of files) if (file.status === "deleted") reasons.push(`deletes ${file.path}`);

  for (const file of files) if (file.oldPath !== null) reasons.push(`renames ${file.oldPath}`);

  for (const file of files) {
    const touched = [file.path, file.oldPath].filter((path) => path !== null);

    if (
      touched.some(
        (path) =>
          rules.isReadonly(path) ||
          !path.endsWith(".md") ||
          path.split("/").some((part) => part.startsWith(".")),
      )
    )
      reasons.push(`touches ${file.path}`);
  }

  if (files.length > MAX_AUTO_FILES) reasons.push(`changes ${files.length} files`);

  if (deps.config.agentReview === "always") reasons.push("review is required for every change");

  return reasons;
}

async function newProblemsOf(
  deps: LandingDeps,
  worktree: string,
  files: FileChange[],
): Promise<Problem[]> {
  await deps.index.reload(
    files.flatMap((file) => (file.oldPath ? [file.path, file.oldPath] : [file.path])),
  );
  await deps.index.settled();
  const known = new Set(deps.index.problems({ includePrivate: true }).map((entry) => entry.id));
  const checked = await deps.openWorktreeIndex(worktree);

  try {
    await checked.settled();

    return checked.problems({ includePrivate: true }).filter((entry) => !known.has(entry.id));
  } finally {
    checked.close();
  }
}

async function blockedChange(deps: LandingDeps, worktree: string): Promise<ChangeSummary> {
  let files: FileChange[] = [];

  try {
    files = await changedFiles(worktree, await mergeBase(deps.config.vaultPath, worktree));
  } catch {
    files = [];
  }

  return summary(files, [], [BLOCKED_REASON], null);
}

/** Commits and rebases the worktree, judges the result and, when allowed, fast-forwards it into the clone. */
export async function land(deps: LandingDeps, request: LandRequest): Promise<LandingResult> {
  const root = deps.config.vaultPath;
  let failure = "";

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      await deps.queue.commitStray();
      await deps.queue.pull();

      const { rebase } = await deps.queue.commitAndRebaseWorktree(
        request.worktree,
        request.message,
      );

      if (rebase.ok) await deps.queue.squashWorktree(request.worktree, request.message);

      const files = await changedFiles(request.worktree, await mergeBase(root, request.worktree));

      if (!files.length) return { kind: "no_changes" };

      const conflicts = rebase.ok ? null : rebase.conflictFiles;
      const reasons = reasonsFor(deps, files, conflicts, []);

      const modes = await output(request.worktree, [
        "diff",
        "--raw",
        "--no-abbrev",
        await mergeBase(root, request.worktree),
        "HEAD",
      ]);

      if (/^:(?:100755|120000) |^:\d+ (?:100755|120000) /m.test(modes))
        reasons.push("touches an executable or symlink");

      if (conflicts || (reasons.length && !request.approved))
        return { kind: "needs_review", change: summary(files, [], reasons, null) };
      const newProblems = rebase.ok ? await newProblemsOf(deps, request.worktree, files) : [];

      if (newProblems.length)
        reasons.push(`check found ${plural(newProblems.length, "new problem")}`);

      if (conflicts || (reasons.length && !request.approved))
        return { kind: "needs_review", change: summary(files, newProblems, reasons, null) };

      const commit = await deps.queue.fastForward(request.branch);

      return {
        kind: "applied",
        change: summary(
          files,
          newProblems,
          request.approved ? request.approvedReasons : [],
          commit,
        ),
      };
    } catch (error) {
      if (error instanceof Error && isSyncBlocked(error))
        return { kind: "needs_review", change: await blockedChange(deps, request.worktree) };

      failure = error instanceof Error ? error.message : String(error);
    }
  }

  const files = await changedFiles(request.worktree, await mergeBase(root, request.worktree));

  return {
    kind: "needs_review",
    change: summary(files, [], [`could not apply the change: ${failure}`], null),
  };
}

/** Per-file unified diffs of a run: its branch against the clone while in review, its commit once applied. */
export async function runDiff(
  deps: Pick<LandingDeps, "config">,
  run: Run,
  worktree: string | null,
): Promise<FileDiff[]> {
  const root = deps.config.vaultPath;
  let cwd = root;
  let from = "";
  let to = "HEAD";

  if (run.status === "needs_review" && worktree !== null) {
    cwd = worktree;
    from = await mergeBase(root, worktree);
  } else if (run.change?.commit) {
    to = run.change.commit;
    from = `${to}^`;
  } else return [];

  const diffs: FileDiff[] = [];

  for (const file of run.change?.files ?? []) {
    const paths = file.oldPath === null ? [file.path] : [file.oldPath, file.path];
    const diff = await output(cwd, ["diff", "-M", "--no-color", from, to, "--", ...paths]);
    diffs.push({ path: file.path, diff });
  }

  return diffs;
}
