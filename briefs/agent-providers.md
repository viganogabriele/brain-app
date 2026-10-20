# Slice: agent-providers

## Goal

Run the agent CLIs the user already pays for, headless, and turn their output into one stream of
`AgentEvent`s: Claude Code (primary), Codex (fallback), and a scripted `fake` provider for tests. Detect
usage-limit, authentication and availability failures precisely (they trigger fallback; other errors do not).

## Read

SPEC §4.1, §4.2 (the table and the bullets are the contract), §4.3, §7 (`AGENT_PROVIDERS`, `CLAUDE_MODEL`,
`CLAUDE_DEEP_MODEL`, `CODEX_MODEL`). `docs/decisions.md`. Contracts: `shared/src/chat.ts` (`AgentEvent`,
`ToolStep`, `ToolKind`, `ProviderName`), `server/src/config.ts`.
Real output captured from the installed versions (Claude Code 2.1.304, codex-cli 0.163.0) is in
`server/test/fixtures/agent-streams/` (`claude-success.jsonl`, `codex-success.jsonl`, added by the lead): parse those exactly.
Your sandbox has no network, so you cannot run the real CLIs against a model; you **can** run
`claude --help` and `codex exec --help` (and `codex exec resume --help`) to check every flag you use. The
lead runs the real end-to-end check after merging.

## You own

- `server/src/agent/provider.ts` (interface + shared helpers), `server/src/agent/claude.ts`,
  `server/src/agent/codex.ts`, `server/src/agent/fake.ts`, `server/src/agent/spawn.ts`,
  `server/src/agent/instructions.ts`
- `server/test/agent/*.test.ts`, `server/test/fixtures/agent-streams/*` (add synthetic error fixtures)

## Interfaces (exact names)

```ts
// provider.ts
export interface RunRequest {
  cwd: string; // the run's worktree
  prompt: string;
  sessionId?: string; // continue the provider's own session
  model: string | null; // null = the CLI's default
  appendSystemPrompt: string; // SPEC §4.3 text (see instructions.ts)
  allowedTools: string[]; // e.g. ["Read","Edit","Write","Glob","Grep","Bash(python3 tools/check.py)"]
  signal: AbortSignal; // abort = stop the run: kill the process group, then yield nothing more
}
export interface AgentProvider {
  readonly name: ProviderName;
  run(request: RunRequest): AsyncIterable<AgentEvent>;
}
export function toolKind(name: string, input: string): ToolKind; // Read→read, Edit/MultiEdit→edit, Write→write,
// Glob/Grep→search, the check command→check, else other
// spawn.ts — spawn without a shell, stdin ignored, detached process group, line-buffered stdout,
// stderr collected (last 4 KB), resolves exit code; kill on abort (SIGTERM, SIGKILL after 3 s).
// claude.ts / codex.ts
export function createClaudeProvider(options: {
  defaultModel: string;
  bin?: string;
  env?: NodeJS.ProcessEnv;
}): AgentProvider;
export function createCodexProvider(options?: {
  bin?: string;
  env?: NodeJS.ProcessEnv;
  model?: string | null;
}): AgentProvider;
export function claudeArgs(request: RunRequest, defaultModel: string): string[]; // exported for tests
export function codexArgs(request: RunRequest, model: string | null): string[];
// fake.ts — replays a script; used by agent-runs tests. Each step may write files in cwd first.
export type FakeStep =
  | { kind: "event"; event: AgentEvent }
  | { kind: "write"; path: string; content: string } // relative to cwd
  | { kind: "delete"; path: string }
  | { kind: "wait"; ms: number }; // honours the abort signal
export function createFakeProvider(
  script: (request: RunRequest, call: number) => FakeStep[],
  name?: ProviderName,
): AgentProvider;
// instructions.ts — the text appended to the system prompt (SPEC §4.3), generic, one line per rule:
export function agentInstructions(input: {
  today: string;
  timezone: string;
  attachments: string[];
  readonly: string[];
  check: string | null;
}): string;
```

## Claude Code (verified facts; check the flag names against `claude --help`)

- Args: `-p --output-format stream-json --verbose`, `--model <m>` when set, plus `--fallback-model
  <defaultModel>` when `model` is set and differs from the provider's `defaultModel` option (the deep choice
  falls back to the default one), `--resume <sessionId>` when set, `--append-system-prompt <text>`,
  `--tools <list>` with the tool names only (`Bash` included only if a `Bash(...)` rule is allowed) so other
  tools do not exist, `--allowedTools <rules…>` with the exact rules, `--permission-mode dontAsk` so anything
  else is denied without prompting, `--strict-mcp-config` with no `--mcp-config` (no MCP servers),
  `--settings` with a JSON string that turns commit and PR attribution off (find the current setting name in
  `claude --help` or the CLI's settings documentation; the installed version accepts
  `{"attribution":{"commit":"","pr":""},"includeCoAuthoredBy":false}`), and the prompt as the last argument.
  Spawn with stdin ignored (the CLI otherwise waits 3 s for stdin).
- Stream (one JSON object per line): `system`/`init` → `session` event (`session_id`); `assistant` messages
  with `content[]` items: `text` → `text` event, `tool_use` → `tool` event (`id`, `name`, a one-line summary
  from `input`: `file_path`/`path`/`pattern`/`command`, paths made relative to `cwd`); `user` tool results →
  ignore; `rate_limit_event` → remember `rate_limit_info.status` and `resetsAt` (epoch seconds);
  `result` → if `is_error` is false: `done`; else an `error`.
- **Unavailable** (fallback) when any of: a `rate_limit_event` with `status: "rejected"`; a `result` with
  `is_error: true` whose `api_error_status` is 401, 403, 429, 503 or 529, or whose `result` text matches
  `/usage limit|rate limit|limit reached|log ?in|authenticat|credit|overloaded|unavailable/i`; the process
  exits non-zero without a `result` line and stderr matches the same pattern, or the binary is missing
  (`ENOENT`). `retryAfter` = ISO of `resetsAt` of the rejected rate-limit event, or a reset time parsed from
  the text when present, else null. Everything else that fails → `{ kind: "other" }`. A run aborted by the
  signal yields nothing further (no error).

## Codex (check against `codex exec --help` / `codex exec resume --help`)

- New session: `codex exec --json -C <cwd> -s workspace-write --skip-git-repo-check` plus `-m <model>`
  only when a model is configured (`CODEX_MODEL`; never a hard-coded name), `-c` overrides that keep the
  network off in the sandbox (`sandbox_workspace_write.network_access=false`), and the prompt read from
  stdin (`-` as the prompt argument, write the prompt then close stdin) — the prompt is
  `appendSystemPrompt + "\n\n" + prompt` (Codex has no append-system-prompt). Resume:
  `codex exec resume <sessionId> --json` with the same `-m`/`-c` options and `-c sandbox_mode="workspace-write"`
  (resume has no `-s`; without it Codex falls back to the user's config), run with `cwd` = the worktree.
- Stream: `thread.started` → `session` (`thread_id`); `item.completed` with `item.type`:
  `agent_message` → `text` (append `\n\n` between messages), `command_execution` → `tool` (kind from the
  command: the check command → check, `cat`/`sed -n`/`rg`/`ls` → read/search, else other),
  `file_change` → one `tool` per change (`add` → write, `update` → edit, `delete` → other with summary
  `delete <path>`); `turn.completed` → `done`; `error` / `turn.failed` → error.
- **Unavailable** when the error message matches `/usage limit|rate limit|hit your limit|log ?in|auth|quota|try again (at|in)/i`
  or the binary is missing; `retryAfter` parsed from "try again at <time>" / "in <n> minutes" when present.

## Rules

- No vault-specific text anywhere: `agentInstructions` is generic (SPEC §4.3 list) and names the readonly
  globs and check command it is given.
- Never put secrets or the vault content in arguments: the prompt carries attachments as paths only.
- Never pass a git-capable tool: Bash is allowed only as `Bash(<exact check command>)`.

## Tests that define done (`server/test/agent/`)

1. `claude.test.ts`: `claudeArgs` for a new run, a resumed run, the deep model with fallback, with and
   without a check command (exact arrays); parsing `claude-success.jsonl` through a fake binary (a small
   Node script in the fixtures dir that prints a fixture file and exits with a given code — pass its path as
   `bin` and the fixture via env) yields `session`, `tool` (relative path), `text`, `done`; synthetic
   fixtures for a rejected rate limit (→ `unavailable` with `retryAfter`), an auth error result, a 529, a
   non-limit error result (→ `other`), a crash with stderr, a missing binary; abort kills the process and
   ends the iteration without an error.
2. `codex.test.ts`: `codexArgs` new and resume (with and without `CODEX_MODEL`); `codex-success.jsonl` yields
   session, tools (command, file change), text, done; usage-limit and other errors; prompt passed on stdin.
3. `fake.test.ts`: scripted steps write files, emit events in order, honour abort during `wait`.
4. `instructions.test.ts`: contains today, timezone, attachments, readonly globs, the check command and the
   fixed rules; no attachment section when empty.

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
