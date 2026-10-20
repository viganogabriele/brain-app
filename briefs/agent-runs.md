# Slice: agent-runs

## Goal

The chat backend (SPEC §4): threads, messages and runs in SQLite; one run at a time with a queue; each run
in its own git worktree; streaming over SSE; landing the result through the git queue with the guarded
auto-apply policy; approve, reject, stop, undo; fallback to the next provider on `unavailable`. This is
where agent edits reach the vault: **write the tests first** (fake provider), and never let a failure leave
the clone dirty, a worktree behind, or a change applied that should have been reviewed.

## Read

SPEC §3.1 (app database), §3.2 (all), §4 (all), §5.7 (problems), §7 (`AGENT_PROVIDERS`, `AGENT_REVIEW`,
models, `DATA_PATH`). `docs/decisions.md`. Contracts: `shared/src/chat.ts` (Thread, Message, Run,
RunStatus, ChangeSummary, FileChange, AgentEvent, ToolStep, FileDiff), `shared/src/api.ts` (chat routes
and request schemas, `UndoRequest`, `ApiError`), `shared/src/events.ts` (`run`, `run-text`, `run-tool`,
`message`). Build on (read, do not change): `server/src/git/queue.ts` (GitQueue: worktrees,
commitAndRebaseWorktree, fastForward, revert, push, blocked), `server/src/agent/*` (providers, fake
provider, `agentInstructions`), `server/src/index/vault-index.ts` (open an index on a worktree to compute its
problems), `server/src/events/hub.ts`, `server/src/http/app.ts` and `errors.ts`, `server/src/config.ts`,
`server/test/helpers/example-vault.ts`.

## You own

- `server/src/chat/store.ts` (better-sqlite3, `DATA_PATH/app.db`, schema migrations by `user_version`)
- `server/src/chat/runner.ts` (RunManager), `server/src/chat/landing.ts` (commit, rebase, diff stats,
  problems, guard), `server/src/chat/transcript.ts` (seed for a fallback provider)
- `server/src/http/routes/chat.ts` (threads, messages, runs) and `server/src/http/routes/undo.ts`
  (`POST /api/ops/undo`), each exporting `register…(app, deps)`; the lead wires them in `main.ts`
- `server/test/chat/*.test.ts`

## Interfaces (exact names)

```ts
// store.ts
export function openStore(file: string): ChatStore; // ":memory:" in tests
export interface ChatStore {
  /* threads, messages, runs, thread_sessions (thread, provider → session id),
  preferences (key → JSON). Plain methods; synchronous (better-sqlite3). */ close(): void;
}
// runner.ts
export interface RunManagerDeps {
  config: Config;
  store: ChatStore;
  queue: GitQueue;
  index: VaultIndex;
  hub: EventHub;
  providers: Map<ProviderName, AgentProvider>; // order = config.agentProviders
  worktreesDir: string; // DATA_PATH/worktrees
  now?: () => Date;
  openWorktreeIndex?: (root: string) => Promise<VaultIndex>; // default VaultIndex.open with checks
}
export class RunManager {
  constructor(deps: RunManagerDeps);
  start(): Promise<void>; // recovery (below), then process the queue
  send(threadId: string, request: SendMessageRequest): { message: Message; run: Run };
  stop(runId: string): Run;
  approve(runId: string): Promise<Run>;
  reject(runId: string): Promise<Run>;
  undo(commit: string): Promise<{ commit: string }>; // also records undoCommit on the run that made it
  idle(): Promise<void>; // resolves when no run is queued or running (tests)
}
```

## Flow (SPEC §4.2–4.4)

1. `send`: store the user message; if the thread's latest run is `needs_review`, the new run `continues`
   it (same worktree and branch, provider session resumed) and the old run becomes `superseded`; else a new
   run. Status `queued`; publish `message` and `run`.
2. One run at a time across all threads, FIFO. For each: choose the provider (the thread's pin while
   `pinnedUntil` is in the future, else the first of `AGENT_PROVIDERS`); worktree
   `worktreesDir/<run-id>` on branch `agent/<run-id>` from HEAD (`queue.addWorktree`), unless continuing;
   model: `config.claudeModel` / `config.claudeDeepModel` by the thread's model choice for claude,
   `config.codexModel` for codex; `allowedTools` = `Read, Edit, Write, Glob, Grep` plus
   `Bash(<check>)` when the schema has a check command; `appendSystemPrompt` = `agentInstructions(...)` with
   the message's attachments; `sessionId` = the thread's stored session for that provider.
3. Stream: `text` → `run-text` events and accumulate; `tool` → `run-tool` and accumulate; `session` → store.
   On `done`: store the assistant message (text + tools), then land.
4. **Fallback**: on `error` with `kind: "unavailable"` from a provider that is not the last in the order:
   discard the worktree (`queue.removeWorktree`), create a fresh one, set `run.provider` to the next one,
   `fallbackReason` = "<Provider> limit reached" (or "unavailable"), pin the thread to it until
   `retryAfter` or now + 30 min, and run the same turn with the prompt seeded by `transcript.ts` (the
   thread's last 20 messages as `User:`/`Assistant:` lines, then the new message). Other errors, or the last
   provider failing → `failed` with the message, worktree removed.
5. **Landing** (`landing.ts`), status `landing`: `queue.commitAndRebaseWorktree(worktree, "agent: <first
   line of the user message, ≤ 60 chars>")`. No commit → `no_changes`, worktree removed. Else compute the
   `ChangeSummary` against HEAD (`git diff --numstat -M` and `--name-status`), open an index on the worktree
   and take the problems that are not in the main index (by id) as `newProblems`. Review reasons (each a
   short sentence): rebase conflict ("conflicts with changes made meanwhile: <files>"), new problems
   ("check found N new problem(s)"), a deleted file ("deletes <path>"), a renamed file ("renames <path>"),
   a readonly file ("touches <path>"), more than 5 files ("changes N files"), `AGENT_REVIEW=always`
   ("review is required for every change"). No reason → `queue.fastForward("agent/<id>")`, `push()`,
   `change.commit` = the new HEAD, status `applied`, worktree removed. Else `needs_review` (worktree kept).
6. `approve`: re-run commit-and-rebase (nothing new to commit) then fast-forward; a conflict keeps it in
   review with the reason updated. `reject`: remove worktree and branch, `rejected`. `stop`: abort the
   provider (or drop a queued run), remove the worktree, `stopped`, keep any partial text as the assistant
   message. While `queue.blocked` (sync conflict), landing waits as `needs_review` with reason
   "sync conflict: writes are stopped".
7. `undo(commit)`: `queue.revert`; conflict → ApiError 409 `conflict` with the message; not undoable → 422.
8. **Recovery** at `start()`: runs left `running` or `landing` → `failed` ("interrupted by a restart"),
   worktrees removed; `queued` runs are processed; `needs_review` runs whose worktree is gone → `failed`.
   Remove stray directories in `worktreesDir` that belong to no run.
9. Threads: title = the first message's first line (≤ 60 chars); `updatedAt` on every message.

## HTTP (`shared/src/api.ts`, Zod-validated, `ApiError` on failure)

`GET/POST /api/threads`, `GET/PATCH /api/threads/:id`, `POST /api/threads/:id/messages`,
`POST /api/runs/:id/stop|approve|reject`, `GET /api/runs/:id/diff` (per-file unified diff of the run's
branch against HEAD, or of its commit when applied), `POST /api/ops/undo`.

## Tests that define done (write them first; fake provider; temp vault with `copyExampleVault({ git: true })`)

1. `store.test.ts`: CRUD, ordering, migrations idempotent.
2. `runner.apply.test.ts`: a fake run that edits one file → `applied`, exactly one new commit on the clone
   with message `agent: …` and the machine identity, no trailer, worktree and branch gone, index shows the
   change, SSE events in order (`run` queued → running → landing → applied, `run-text`, `message`).
3. `runner.guard.test.ts`: one test per review reason (delete, rename, readonly file, 6 files, new problem
   via an unresolved link, `AGENT_REVIEW=always`, rebase conflict made by committing to the clone during the
   run); each ends `needs_review` with that reason and the clone untouched; approve applies (and approve
   after a later conflicting commit stays in review); reject cleans up.
4. `runner.flow.test.ts`: no changes → `no_changes`; stop during a `wait` step → `stopped`, no commit,
   worktree gone; queue order across two threads; a follow-up during review → old run `superseded`, the new
   run continues the same worktree and session; fallback: fake `claude` yields `unavailable` with
   `retryAfter` → fake `codex` runs in a fresh worktree with the transcript in its prompt, `fallbackReason`
   set, thread pinned until `retryAfter` (and 30 min when null), next message goes to codex; an `other`
   error does not fall back; recovery after a simulated restart.
5. `undo.test.ts`: undo of an applied run → revert commit `app: undo …`, `undoCommit` recorded, file back;
   a conflicting undo → 409 and nothing changes.
6. `routes.test.ts`: every chat route through `app.request` (status codes, schemas, 404s).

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
