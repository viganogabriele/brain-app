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

## Phase 2 — write path and chat

- `git-queue` (finished on Sonnet after Codex ran out of credits): one serialised queue for every git
  operation. Lead additions: undoing an already-undone change is refused cleanly (no revert left in
  progress); a pull now fetches first and only rebases (with `--rebase-merges`) when the remote tip is not
  already in HEAD — found with a real three-clone test where a conflict the user had merged by hand kept
  coming back.
- Real sync test (bare remote, server clone running the app, laptop clone): a laptop push shows through the
  API within one pull interval (now 30 s, see decisions); a stray edit on the server is committed as
  `external: <file>` with the owner's identity and pushed; a conflicting edit on both sides aborts the
  rebase, keeps the server's file, shows `conflict` with the file, and clears after a hand merge.
- `agent-providers`: verified with real runs of Claude Code and Codex on a copy of the example vault (file
  tools only, the exact check command allowed, `[[slug]]` in replies).
- `chat-ui` and `agent-runs` merged: SQLite threads and sessions, one provider run at a time, streaming,
  guarded landing, review, follow-ups, stop, recovery and Undo. Review approval claims the run before any
  asynchronous work; shutdown waits for active approvals. Follow-ups land as one commit with the original
  request's subject and the configured identity, and Undo reverts the whole change.
- The runtime now opens the store, creates the configured providers, registers chat and write routes, and
  closes the runner before the store and index. Cleanup of an owned agent worktree remains available
  during a sync conflict; protections against deleting the vault or another branch remain in place.
- Real HTTP flow against a fresh temporary copy of the real vault, with no remote: Claude reported its
  usage limit, the app fell back to Codex, and the requested new item landed as one commit with the owner's
  identity and no attribution trailer. It appeared in its collection and the graph with the requested
  link. Undo removed it, restored the original git tree, removed the graph node, and left the copy clean.
  This verifies the real fallback path; Claude's editing path was unavailable during this run.

## Phase 3 — deployment, part one

- `deploy` (Sonnet): Dockerfile, compose, access check, health route, PWA, `docs/deploy.md`.
- Image built from `main` and run against a copy of the real vault (origin removed, so nothing could be
  pushed): 401 without the `Tailscale-User-Login` header, 200 with it, container healthy, runs as the
  host uid, Claude Code 2.1.304 and codex 0.163.0 inside, a stray edit committed as `external:` with the
  owner's identity.
- The integrated image also passed a fresh synthetic-vault smoke test: access header enforcement,
  SQLite persistence, direct write and exact Undo, configured git identity, non-root execution and a
  clean vault afterward. Built with the host's uid/gid (1001 here) so mounted data stays writable.
- Part two (deploying to the VPS) waits for the owner's go-ahead.

## Phase 4 — direct edits

- Server operations merged and pushed: validated `setField`, `createItem` and `writeSource`, stale-hash
  refusal, atomic replacement with mode preservation, rollback on commit failure, and one app commit per
  accepted write. Hash validation through rollback holds the shared git queue. Validation reloads the
  index after pulling, so newly pulled readonly rules apply immediately, including to new destinations.
- The server slice passed all 705 tests both in its worktree and after integration on `main`.
- `e2e/write-flow.spec.ts` checks create, set-field, stale-hash refusal, source save, graph visibility and
  exact Undo through the real HTTP server with the item page open. Together with the disk-update test,
  all four Playwright cases pass on desktop and a 390 px phone; updates stay within 2 seconds.
- Direct editing controls integrated: typed inline properties, links and lists, required-field creation,
  CodeMirror source editing, board/calendar moves, task checkboxes and quick add, History and Recent
  changes Undo. Open editors retain their initial hash and draft across live index updates.
- Browser verification on desktop and a 390 px phone covered creation, inline rename, source save and
  Undo, task completion and quick add, a keyboard board move and the calendar's mobile date action.
  Each accepted operation produced one commit and appeared through the API. Removed a duplicate Done
  column; dialog and sheet close controls now have 44 px targets, measured in the phone layout.
- Final integrated formatting, lint and type checks passed; all 781 tests passed across 65 files.

## UI correction — 2026-10-21

- Integrated Luna's collection, item-inspector and shell corrections after reviewing the complete diffs.
  Uploaded screenshots showed the rejected running app; the original canvas remains inaccessible, so
  this is a visual correction rather than a verified reproduction of that canvas.
- Collection controls now have deliberate primary and secondary rows; tables have quiet sortable headers
  and semantic column widths. Long URL labels are shortened while their full targets remain accessible.
  Notes use mobile cards; board handles retain 44 px phone targets.
- Item properties display typed values until editing is activated. Draft hashes remain pinned; Escape
  cancels and restores focus, and a stale-hash conflict closes the stale editor after refetching. The
  reading column and inspector adapt to the available content width, including with chat open.
- Refined navigation, search, Today and chat surfaces. Large commit file lists use a disclosure instead
  of filling the page. Browser checks confirmed contained table overflow on desktop and no page overflow
  at 390 px, with 44 px collection controls.
- Validation after integration: formatting, lint and type checks passed; all 781 unit tests across
  65 files passed; production build passed; all six Playwright cases passed on desktop and phone,
  including explicit property activation, cancellation without a write, single-commit save and exact Undo.

## Technical audit hardening — 2026-10-21

- Agent landing evaluates review policy before starting external checks. Non-Markdown files, hidden
  paths, executable modes and symlinks require review. Worktree indexes use the main vault's schema;
  external checks execute in a temporary copy of trusted main-vault files with candidate Markdown
  overlaid. Candidate scripts and configuration are not executed by this validation path.
- Claude exposes scoped file tools, disables Bash, hooks, project settings and MCP, and denies git and
  credential paths. Agents and checks receive a small environment allowlist. The existing Codex
  workspace-write/network-off policy remains, with an unambiguous `--model=...` argument. Agent
  processes have a 20-minute deadline and their process groups are killed on stop/close.
- Markdown images must be same-origin. HTTP responses set CSP and security headers; API writes reject
  cross-origin requests and oversized bodies. Unauthenticated mode requires a loopback bind and accepts
  only local Host names. HTTPS origin checks support authenticated Tailscale Serve termination.
- Chat is explicitly a private workspace independent of the dashboard toggle, documented in SPEC §4.5
  and labeled in the UI. Chat caches and requests no longer depend on dashboard visibility; commit
  subjects never contain message text. Dashboard read filtering remains in place.
- Sync preserves in-progress manual merges/rebases, limits git execution time and avoids retrying
  non-fast-forward pushes. Resolved operations unblock both local and remote vaults; a stale
  `REBASE_HEAD` left by Git after a successful continuation is not treated as an active rebase.
  Dashboard edits can commit offline. Watcher errors enable periodic reload.
  Interrupted review continuations/approvals retain their worktrees and return to review. SSE clients
  disconnect when their event backlog exceeds its bounds; reconnecting refreshes chat state.
- Composer typing no longer navigates on mobile. Visibility changes prefetch active reads before
  switching, keeping forms mounted; source drafts also survive a temporary unmount. Browser tests cover
  both visibility directions on desktop and phone. CodeMirror loads only when editing starts.
- Dashboard writes refresh touched files and rescan only when schema changes. Full scans use bounded
  concurrent reads with symlink containment checks. History uses batched NUL-delimited logs with skip
  pagination and a 10,000-commit request budget. SSE invalidates vault reads rather than all queries;
  collections and link pickers fetch link targets without graph edges. Chat message rows are memoized,
  and streaming scroll follows only when already near the bottom.
- Chat and tasks share one ordered SQLite migration system. Legacy task import runs once, with a
  persistent receipt for each imported path; existing task databases are treated as already imported
  during upgrade so previously deleted tasks do not return. Task updates fetch only their own row.
- Added GitHub CI for check, unit tests and desktop/phone Playwright. Consolidated link resolution,
  raw-value checks and drag sensors; removed the unused graph canvas and force-graph dependency.
  Frontmatter closing fences accept trailing whitespace. Service-worker caches rotate per build and
  bound retained assets; client errors no longer expose raw schema errors or retry ordinary 4xx.
- Deployment uses root-owned application files, dedicated container CLI credentials, dropped
  capabilities, no-new-privileges and pinned read-only SSH known_hosts. Host CLI settings are no longer
  mounted; dedicated credential state remains writable for token refresh. See docs/deploy.md before
  upgrading an existing deployment.
- Validation: `pnpm check`, 819 unit tests in 73 files, production build and `pnpm audit` passed.
  Playwright: 23 passed, one intentionally skipped, across desktop and phone. Compose configuration
  validated. A complete Docker image build and a container smoke test passed, covering authenticated
  static/API responses, CSP, HTTPS proxy origins, cross-origin write rejection, task creation/deletion,
  the healthcheck and non-root execution with root-owned application files. Real provider sessions and
  container credential login were not exercised. CLI permissions and the Codex sandbox do not constitute
  complete isolation from every readable container file; abrupt SIGKILL cleanup still depends on
  process/container supervision.

Permission behavior follows the installed CLI contract and the official
[Claude file permission documentation](https://code.claude.com/docs/en/permissions) and
[hook disabling documentation](https://code.claude.com/docs/en/hooks#disable-or-remove-hooks).

## Cortex redesign and the Markdown cockpit

- New visual system (Cortex): near-black ground with an ambient layer (aurora, nebula, grid, stars,
  mesh, plain), glass panels, pointer spotlight, Geist / Geist Mono / Instrument Serif, a turning brain
  orb, sliding active pills, rise-in entrances. All of it reads CSS variables set from `.brain/theme.md`.
- `/` is now a dashboard defined in `.brain/dashboards/home.md`; more spaces live at `/d/<name>`; the
  previous Today page moved to `/today`. Twenty-one widget types (greeting, tasks, agenda, counters,
  breakdowns, collection lists and cards, stale items, resurfacing, a live link graph, an activity
  heatmap, capture, ask, pinned notes, text, launchpad, countdown, focus timer, world clock, vault
  health, habits, goals). Edit mode: drag to reorder, sizes, a settings sheet generated from each
  widget's option schema, duplicate, remove with Undo, add from a gallery, edit the Markdown source.
  Habits and goals keep their state in their own block.
- Customize (`/customize`, ⌘,): live theme studio that writes `.brain/theme.md`. ⌘K gained spaces,
  accent and background switching and "Add task"; `?` lists shortcuts, `g` chords and `1–9` navigate.
- Server: `GET /api/cockpit`, `POST /api/cockpit/write|remove` (whitelisted paths, base-hash checks,
  one `app:` commit each), `GET /api/activity`, and a `cockpit` SSE event from the watcher. Missing
  files are generated from the vault's structure only. The chat agent's instructions describe the
  format; its edits under `.brain/` still wait for review.
- Validation: `pnpm check` clean; unit tests pass (new: shared parser round-trips, server cockpit
  service, dashboard rendering and write-back); Playwright 25 passed and 1 skipped after fixing a
  320px overflow.

## Polish: smarter tasks, 3D graph, models, board, speed

- Tasks: a quick-add parser in `shared/` (English and Italian dates, `!high`/`!low`, `#list`) with
  live, removable chips on the Tasks page, Today, the dashboard widget and quick capture; a ranking
  (overdue, due soon, priority, age) that drives "Next up", the widget order and the groups (Overdue,
  Today, Tomorrow, This week, Later, No date, Completed); optimistic complete / reschedule / priority /
  list / delete with Undo; row actions on hover and focus; links in notes.
- Graph: WebGL 3D view (3d-force-graph + three, loaded only on `/graph`) with bloom, glowing nodes
  coloured by collection, travelling sparks on links, star dust, idle rotation and camera flights that
  frame a page with its neighbours; the 2D view stays as a toggle and the fallback without WebGL.
- Chat models: the newest model of every Claude and Codex family the local CLIs report
  (`~/.claude.json`, Codex `models_cache.json`), grouped by provider; `claude:<id>` choices.
- Boards: whole-card drag (long press on touch), a "Move to" menu on every card, and the dropped card
  waits in its new lane, marked pending, until the index confirms it (SPEC §3.2 updated).
- Speed: the ambient light no longer uses CSS blurs (soft gradients and a mask instead) and its grain
  is a static, plain layer; cards no longer use `backdrop-filter` (the moving light forced a re-blur
  of every card on every frame); entrances animate only opacity and transform. Measured in headless
  Chromium without a GPU on the production build: idle home 6 → 30 fps, while navigating 5 → 20 fps.
  Pages and their data are preloaded on hover/focus (the 3D graph chunk too) and, in production, the
  main pages' code on idle; no white flash before the app.
- Details: dashboard actions no longer overlap a first block that is not the greeting, sentence-case
  field labels, hover-revealed table row actions, distinct board lane tones, a real link on card
  arrows, a nicer "Ask" on stale items.
