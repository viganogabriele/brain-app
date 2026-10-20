# Slice: chat-ui

## Goal

The chat surface of SPEC §4.5: the persistent right pane on desktop and the Chat tab on the phone, with
threads, streaming markdown, the collapsed tool trace, `[[slug]]` chips, the change card (Applied + Undo,
or Needs review + Approve/Reject), and the composer (context chips, model chip, send/stop, mic). It replaces
the stub `ChatPanel`.

## Read

SPEC §4 (all), §5.1 (layout), §5.9. `docs/design.md` (Chat). `docs/decisions.md`. Contracts:
`shared/src/chat.ts`, `shared/src/api.ts` (chat routes, `SendMessageRequest`, `UpdateThreadRequest`,
`UndoRequest`), `shared/src/events.ts` (`run`, `run-text`, `run-tool`, `message`). Web code you use but do not
change: `web/src/lib/api.ts`, `web/src/lib/queries.ts`, `web/src/lib/sse.ts` (extend it only through the
hook it exposes for extra event handlers; if it has none, say so and the lead adds it),
`web/src/lib/chat-dock.tsx` (draft, attachments, open state), `web/src/components/markdown/*` (the
renderer with wikilinks), `web/src/components/shell/*` (where the pane is mounted), `web/src/components/ui/*`.

## You own

- `web/src/components/chat/**` (replace `chat-panel.tsx` keeping its export), `web/src/lib/chat.ts` (hooks:
  `useThreads`, `useThread(id)`, `useSendMessage`, `useRunAction`, `useUndo`, live run state from SSE)
- `web/test/chat/**`

## Behaviour

- **Threads**: list of recent threads (title, relative time, a dot while a run is active), "New thread";
  desktop: a collapsible list at the top of the pane; phone: a sheet. The selected thread id lives in the
  URL search param `thread` on `/chat` and in memory for the pane.
- **Messages**: user right-aligned on `bg-muted`; assistant left, rendered with the shared `Markdown` where
  `[[slug]]` resolves through `useGraph()` nodes (slug → path, title) and renders as a chip linking to the
  item (on the phone: navigate and leave the chat). While a run streams, append `run-text` chunks live.
- **Tool trace**: one collapsed line per run: "› N steps · read 3, edit 2, check" (counts by `ToolKind`),
  expandable to the list of step summaries.
- **Status line** for a run: queued ("waiting for the previous run"), running (spinner), landing
  ("checking"), `fallbackReason` as "via Codex: Claude limit reached", failed (error), stopped.
- **Change card** (`Run.change`): "Applied · 2 files +3 −1 · ✓ checks" with **View diff** (dialog with the
  per-file unified diff from `GET /api/runs/:id/diff`, monospace, additions/deletions coloured with
  `text-primary` / `text-destructive`) and **Undo** (`POST /api/ops/undo`; disabled once `undoCommit` is
  set: "Undone"). Needs review: warning border, the reasons, **Approve** / **Reject**. Superseded: muted.
  No changes: nothing but the answer.
- **Composer**: auto-growing textarea (Enter sends, Shift+Enter newline; on the phone Enter is a newline and
  the Send button sends); context chips from the chat dock attachments (the current item page attaches its
  path by default; × removes); model chip toggling Sonnet / Opus (`PATCH` the thread's model; the label
  comes from the choice, not from a model id); Send becomes Stop while a run of this thread is active; a
  mic button only when `window.SpeechRecognition ?? window.webkitSpeechRecognition` exists (appends the
  transcript to the draft). The draft and attachments come from `useChatDock()`, so "Ask about this", "Fix"
  and "Ask: …" arrive pre-filled; nothing is ever sent automatically.
- Live updates: handle `run`, `run-text`, `run-tool`, `message` SSE events by updating the thread query
  cache; after a run reaches a final state, invalidate the thread.
- 44px targets, keyboard (focus the composer with `/` when the pane is open), visible focus, `aria-live`
  polite on the streaming message.

## Tests that define done (`web/test/chat/`, injectable fetch and EventSource, no module mocking)

1. Sending a message posts the right body (text, attachments, model) and clears the draft; Stop appears
   while running and posts stop.
2. Streaming: `run-text` chunks render progressively; `run-tool` events update the trace counts; the final
   `message` replaces the stream.
3. Change cards: applied (Undo posts and then shows Undone), needs review with reasons (Approve/Reject
   post), View diff renders the diff, fallback line.
4. Wikilink chips resolve to item links; unresolved ones stay red text.
5. Prefill from the chat dock reaches the composer with chips; removing a chip; the mic button only exists
   when the API exists.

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
