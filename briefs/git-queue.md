# Slice: git-queue

## Goal

Every git operation on the vault clone through one serialised queue (SPEC §3.1, §3.2): commit, stray-edit
commit, revert (Undo), fast-forward merge, worktree add/remove, rebase of a branch, pull with conflict
detection, push with retry, and the sync status that `/api/meta` exposes. This is where files can be lost:
**write the tests first** (commit the test file content in your first step of work, run it red, then
implement), and keep every operation recoverable.

## Read

SPEC §1 (principles 1, 4, 6), §3.1 (Git queue), §3.2 (all), §4.4 (steps 1, 3, 5, 7: the queue provides the
primitives, the agent-runs slice uses them), §7 (configuration: `GIT_REMOTE`, `GIT_AUTHOR_*`).
`docs/decisions.md`. Contracts: `shared/src/vault.ts` (`SyncStatus`, `Commit`), `server/src/config.ts`.
Existing code (read, do not change): `server/src/git/log.ts` (`originOf`, `readLog`), `server/src/sync/status.ts`
(`SyncStatusSource`), `server/src/index/vault-index.ts`, `server/test/helpers/example-vault.ts`.

## You own

- `server/src/git/run.ts` (spawn wrapper), `server/src/git/queue.ts`, `server/src/sync/loop.ts`
- `server/test/git/queue.test.ts`, `server/test/git/sync.test.ts` (+ helpers under `server/test/git/`)

## Interfaces (exact names)

```ts
// git/run.ts — spawn `git` with args (never a shell string), cwd, env; resolves { code, stdout, stderr };
// GIT_TERMINAL_PROMPT=0; LC_ALL=C. No identity flags here.
export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}
export function git(
  cwd: string,
  args: string[],
  options?: { env?: NodeJS.ProcessEnv; input?: string },
): Promise<GitResult>;

// git/queue.ts
export interface GitQueueOptions {
  root: string; // the vault clone
  author: { name: string; email: string } | null; // null = the clone's configured identity
  remote: string | null; // GIT_REMOTE (a remote name or URL); null = local-only
  isOwnPath?: (path: string) => boolean; // unused for now; leave out if you do not need it
}
export type RevertResult =
  | { ok: true; commit: string }
  | { ok: false; reason: "conflict" | "not-found" | "not-undoable"; message: string };
export type RebaseResult = { ok: true; head: string } | { ok: false; conflictFiles: string[] };
export class GitQueue {
  constructor(options: GitQueueOptions);
  /** Runs fn after every queued job before it; jobs never overlap. A thrown error rejects only that job. */
  run<T>(label: string, fn: () => Promise<T>): Promise<T>;
  /** Stage exactly `paths` (adds, edits, deletions) and commit with `message`. Null when nothing changed. */
  commitPaths(paths: string[], message: string): Promise<string | null>;
  /** Commit every uncommitted change in the clone as `external: <files>` (≤ 5 names, then `and N more`). */
  commitStray(): Promise<string | null>;
  /** `git revert --no-edit` of an app/agent commit with message `app: undo <short> <original subject>`;
   *  aborts and returns `conflict` when it does not apply. */
  revert(commit: string): Promise<RevertResult>;
  addWorktree(path: string, branch: string): Promise<void>; // from HEAD
  removeWorktree(path: string, branch: string): Promise<void>; // force; deletes the branch; idempotent
  /** In the worktree: commit all changes as `message` (null when clean), then rebase onto the clone's
   *  current HEAD; on conflict `rebase --abort` and report the files. */
  commitAndRebaseWorktree(
    worktree: string,
    message: string,
  ): Promise<{ commit: string | null; rebase: RebaseResult }>;
  /** Fast-forward the clone's branch to `branch`. Fails (throws) if not a fast-forward. */
  fastForward(branch: string): Promise<string>;
  /** `git pull --rebase` (no-op without remote). On failure: abort the rebase, enter conflict state. */
  pull(): Promise<{ ok: boolean }>;
  /** Push with up to 3 attempts (1 s, 3 s backoff). Failure sets `state: "error"` and the message. */
  push(): Promise<{ ok: boolean }>;
  status(): SyncStatus; // also implements SyncStatusSource
  onStatus(listener: (status: SyncStatus) => void): () => void;
  /** True while in conflict: every write must be refused (HTTP 423). */
  get blocked(): boolean;
}
// sync/loop.ts — every `intervalMs` (60 000): commitStray → pull → push if ahead. Also exported as one
// tick for tests. Skips a tick while one is running. Stopped by the returned function.
export function startSyncLoop(
  queue: GitQueue,
  options?: { intervalMs?: number; onTick?: () => void },
): () => void;
export function syncTick(queue: GitQueue): Promise<void>;
```

## Rules

- **Identity**: when `author` is set, pass it via the environment (`GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`,
  `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`) of commit/revert/rebase; otherwise git's own configuration.
  Never add trailers (`Co-Authored-By`, `Signed-off-by`, anything), never `--author` with any other identity.
  Tests assert the exact full commit message (`git log -1 --format=%B`) and the author/committer.
- Messages carry the origin prefix (`app:`, `agent:`, `sync:`, `external:`); the caller passes `app:` and
  `agent:` messages; the queue writes `external:` (stray) and `app: undo …` itself.
- `revert` only accepts commits whose origin is `app` or `agent` (use `originOf`) → else `not-undoable`.
- **Conflict state**: a failed `pull --rebase` → `git rebase --abort` (and `git merge --abort` if needed),
  `state: "conflict"`, `conflictFiles` from `git diff --name-only --diff-filter=U` collected before the
  abort, `blocked = true`. It clears only when a later `pull()` succeeds (the user resolved it in a
  terminal). Never resolve anything automatically, never `reset --hard`, never `push --force`, never delete
  a branch that is not `agent/*`.
- `ahead` = commits on HEAD not on the upstream (0 without remote). `state`: `local` without remote,
  `syncing` during pull/push, `idle` after success, `error` after a failed push (with message), `conflict`.
- `lastPullAt`/`lastPushAt` are ISO strings of the last success.
- Stray edits: `git status --porcelain=v1 -z` (untracked included, respecting `.gitignore`) → `git add -A`
  → commit. The clone is clean after `commitStray()`.
- Errors from git carry stderr in the thrown message. A job that throws never leaves the queue stuck.

## Tests that define done (write them first)

Use temp repos: a bare "remote" repo, a server clone (`copyExampleVault({ git: true })` then add the bare
repo as `origin` and push), and a second "laptop" clone of the bare repo for concurrent changes.

1. Serialisation: 20 concurrent `run` jobs that each append to a shared array with awaits inside never
   interleave; a throwing job does not stop the next.
2. `commitPaths`: exact message and identity (with and without `author`), only the given paths are in the
   commit while another dirty file stays uncommitted; deletion of a path; nothing to commit → null; no
   trailer in `%B`.
3. `commitStray`: untracked + modified + deleted files committed as `external: …` with the names; ignored
   files are not; clean afterwards.
4. `revert`: an app commit is reverted (file content back, message `app: undo <short> <subject>`); a
   non-app commit → `not-undoable`; a revert that conflicts with a later commit → `conflict`, the clone is
   clean and unchanged (`git status` empty, HEAD unchanged).
5. Worktrees: add, commit-and-rebase onto a HEAD that moved (clean case → new head is a descendant of HEAD;
   conflicting case → `ok: false` with the file, worktree left clean on its pre-rebase commit),
   `fastForward`, `removeWorktree` deletes the branch and the directory and is idempotent.
6. Sync: laptop pushes, `pull()` brings the change; app commit + `push()` reaches the bare repo; a
   conflicting laptop change → `pull()` returns false, `state: "conflict"`, `conflictFiles` lists the file,
   `blocked` is true, the clone has no rebase in progress (`.git/rebase-merge` absent) and its HEAD is the
   pre-pull HEAD; after the laptop side is fixed (resolve by making the remote agree), `pull()` clears it.
   Push failure (remote removed) → `error` with message and `ahead` > 0. `syncTick` commits a stray edit,
   pulls and pushes in that order. Without a remote: `state: "local"` and pull/push are no-ops.

## Rules (non-negotiable)

- **Git attribution**: every commit uses only the git identity already configured on this machine. Never add
  `Co-Authored-By: Claude`, "Generated with Claude Code" or any similar trailer or footer to commits, PRs,
  issues or comments, and never use an AI identity as author or committer. This also holds for the commits
  the app makes on the vault (SPEC §3.2).
- **No vault-specific code.** Server and web code must not mention any folder, field, status or name of the
  owner's vault (people, events, linkedin, ideas, posts, projects, example-org, last_contact, …). All of that
  comes from inference or `.brain/schema.json`. `server/test/vocabulary.test.ts` greps `server/`, `web/` and
  `shared/` for these words and fails if it finds any.
- **No real data in this repository.** Tests and the demo use `examples/vault/`, a small synthetic vault.
  Invented names only.

## How you work

- You are in a git worktree of `brain-app` on branch `wip/<slice>`. **Do not commit, do not push**, do not
  create branches. The lead reviews your diff and commits it.
- Do not edit `package.json` files, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `vite.config.ts` at the root,
  anything under `shared/`, `server/src/vault/types.ts`, `server/src/config.ts`, `examples/vault/`, `SPEC.md`,
  `docs/` or `briefs/`. The sandbox has no network: run `pnpm install --offline` once if `node_modules` is
  missing. If you need a package or a contract change, stop and say so in your final message: the lead adds
  it and resumes you.
- Read `SPEC.md` sections listed below, `docs/decisions.md` (binding) and, for UI work, `docs/design.md`.
- Toolchain is Vite+ (`vp`): `pnpm exec vp check` (format + lint + typecheck), `pnpm exec vp check --fix`,
  `pnpm exec vp test` (all Vitest projects) or `pnpm exec vp test <file>`. Tests import from
  `vite-plus/test`, not `vitest`. `vi.mock` is banned by lint: inject dependencies instead.
- Lint is strict (oxlint with anti-slop and shadcn lint). Never add `oxlint-disable`, `eslint-disable`,
  `@ts-ignore`, `@ts-expect-error` or `any`; never skip, weaken or delete a test. Fix the code instead. Type
  assertions need a `// SAFETY: <invariant>` comment immediately before them; prefer parsing with Zod at I/O
  boundaries.
- TypeScript strict, ESM, `.ts` extensions in relative imports (`import { x } from "./x.ts"`).
- Keep code plain and small: no speculative abstractions, no comments that restate the code.
- "Done" means: the tests listed below exist and pass, and `pnpm exec vp check` and `pnpm exec vp test`
  are both green for the whole workspace.

## Final message

End with a short report: what changed (files), what was tested and how, anything you could not do, and open
questions. Do not paste whole files.
