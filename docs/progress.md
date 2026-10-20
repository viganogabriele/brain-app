# Progress

Lead's log, newest last. One section per phase.

## Setup

- Fast-forwarded to SPEC v2. Scaffolded pnpm workspaces (`shared`, `server`, `web`, `examples/vault`) on
  Vite+ 1.3.0: one root `vite.config.ts` for lint (oxlint + vendored anti-slop + `@shadcn/lint`), format
  (oxfmt) and the Vitest projects; type checking through `vp check`.
- `web/`: Vite + React 19, TanStack Router (file routes) + Query, Tailwind v4 CSS-first with the SPEC §5.9
  tokens, shadcn/ui (new-york) components, Inter and JetBrains Mono bundled.
- `shared/`: Zod schemas for every API response and request, SSE events, chat/run types, wikilink and
  vault-date helpers (tested).
- `examples/vault/`: 38 synthetic markdown files over 5 collections + notes, with every edge case the index
  and the writer must survive.
- `server/test/vocabulary.test.ts`: fails if the owner's vault vocabulary appears in any source file.

## Phase 0 — vault contract

Done on branch `brain-app-contract` of `the vault repository` (one commit, not merged, not pushed):
`AGENTS.md`, `CLAUDE.md`, `.brain/schema.json` (6 collections, enums, required fields, staleness on the
contact date, `done` on tasks, private/readonly/ignore globs, check command), `tasks/_template.md`, routing
row and Files entry for `tasks/` in `index.md`, and `tools/brain.py` reading required fields and enums from
the JSON schema (stdlib only), one problem per line starting with the path (summary on stderr).
`python3 tools/brain.py check` reports the same 9 pre-existing problems as before the change. The owner
merges it.
