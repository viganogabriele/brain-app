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

## Phase 1 — index and read-only dashboard

Merged slices (each reviewed in full, squashed into one commit, suite green after merge):

- `vault-core`: scan with ignore rules, frontmatter reader with exact key ranges (refuses blocks whose
  values do not fit their lines), links, privacy. Probed on a copy of the real vault: 88 items, 5
  templates, 80 frontmatter blocks, ranges and values all consistent.
- `infer-schema`: collections, field types, titles, summaries, views, colours. On the real vault copy it
  finds the six declared collections with the right enums, and five of them by inference alone.
- `index-watch-sse`: two views (full and public) so privacy holds by construction; problems, MiniSearch,
  agenda, watcher, SSE. Sent back once: its redactor rewrote any word equal to a private slug in public
  prose; now only links to private items are hidden. Opens the real vault copy in ~250 ms.
- `writer` (Phase 2 work started early, it only needed `vault-core`): setField/createItem, verified by
  re-parsing; property tests over every file of the example vault and of the real vault copy
  (`BRAIN_TEST_VAULT`), 93 extra file cases, all byte-safe.
- `web-shell`, `web-item`, `web-graph-search`, `web-views`.
  Integration fixes by the lead: `erasableSyntaxOnly` (the server runs on Node's type stripping), a check
  command that prints problems and exits 1 is not a failed check, queries stay fresh until SSE invalidates
  them, `useNotes`, `useServerEvents`, a declared `title`/`name` field is the title field.
- `read-api` (sent back once: it added a second, response-level redaction that rewrote private slugs inside
  public prose; removed, privacy stays in the index views plus commit-list filtering).

**Done when — checked for real.** `e2e/live-update.spec.ts` (Playwright, real server and Vite, fresh copy
of the example vault): an edit made on disk shows on the open item page within 2 seconds without a reload,
on desktop and on a 390 px phone. Screenshots of every screen at both sizes reviewed by the lead; six
polish items went to a `web-polish` slice.
**Against a copy of the real vault** (temp dir, never the original): every read route returns 200; the
index opens in ~250 ms; six collections, 11 notes; with private mode off no private slug or `[private]` line
appears in any response, and the private files return 404.
