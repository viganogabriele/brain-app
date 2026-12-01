# Decisions

Where SPEC.md is silent, the simplest option that respects its principles (§1). One line each, newest last.

- The local checkout was behind `origin/main`; fast-forwarded to get SPEC v2 before starting.
- The owner's vault was not on this machine; cloned to `the vault repository` (read-only, plus the Phase 0 branch).
- The design canvas cannot be read from this environment; `docs/design.md` is written from SPEC §5.1, §5.9 and §11.
- Toolchain: Vite+ 1.3.0 (`vp`). Lint and format config live in the root `vite.config.ts` (Vite+ ignores `.oxlintrc.json` / `.oxfmtrc.json` in favour of it).
- anti-slop is vendored in `tools/oxlint/anti-slop/` (upstream commit 13909c9, MIT), imports rewritten to `vite-plus/lint/plugins`, Effect rules dropped (no Effect here), `no-runtime-typeof` allows type guards.
- Type checking is `vp check` (tsgolint, TypeScript 7). No `baseUrl` in any tsconfig (tsgolint does not support it).
- Tests import from `vite-plus/test`. `vi.mock` is banned (anti-slop): dependencies are injected.
- shadcn's sonner wrapper is fixed to the dark theme (no `next-themes`); toggle and toggle-group were not kept.
- A folder (never the vault root) is a collection when more than half of its direct items have a parseable, non-empty frontmatter, or it has a template with frontmatter, or the schema declares it.
- Link matching is case-insensitive. A target with `/` matches a vault path without `.md`; otherwise a slug.
- A link to a duplicated slug resolves to the first path in sort order; the duplicate itself is a problem.
- Only full dates (`YYYY-MM-DD`) reach Today's agenda and the calendar; staleness of a partial date uses the last day of its period.
- Quick add creates an item in the first collection, in navigation order, that has a `done` field.
- With private mode off, commit lists drop private paths, hide commits that touch only private files, and replace private paths in subjects.
- SSE has no replay: on connect the server sends `hello {version}`; a client whose last version differs refetches everything.
- Added `GET /api/agenda?from&to` for the all-collections calendar on Today.
- Web routes: `/` Today, `/c/$name` collection, `/items/$` item by vault path, `/notes`, `/graph`, `/problems`, `/chat`, `/browse` (phone).
- `ItemDetail.source` is null when private lines were withheld, so "Edit source" can never drop hidden content.
- The example vault uses its own collection names (contacts, gatherings, books, recipes, tasks) so the vocabulary test can ban the owner's.
- The vocabulary test bans `events` only as a folder (`events/`) or a string literal, since `/api/events` is a mandated route.
- `pnpm demo` copies `examples/vault/` into `data/demo/vault` and `git init`s it, so demo commits never touch this repository.
- The PWA `start_url` is `/chat`: the phone's landing tab is Chat (SPEC §5.1).
- Codex ran out of credits during Phase 2; from then on, slices run on Claude Sonnet subagents in the same worktrees with the same briefs and rules.
- The sync loop pulls every 30 s, not 60 s: with 60 s polling a laptop push could take over 60 s to show, missing the Phase 3 target. A pull also fetches first and skips the rebase when HEAD already contains the remote tip, so a conflict the user merged by hand is not replayed.
- The owner requested GPT-6-Luna for the remaining workers and reviews; write-safety slices use high reasoning.
- A reviewed run and its follow-ups land as one commit named after the original request, so Undo reverses the entire change.
- Direct writes hold the shared git queue from hash validation through replacement, commit and rollback; queue transactions expose operations that do not enqueue another job.
- An open editor retains the content hash from the start of its draft; live updates cannot replace an unsaved source draft or silently approve an overwrite.
- The look and the dashboards are Markdown in the vault (`.brain/theme.md`, `.brain/dashboards/*.md`), not app settings: they sync, diff and revert like notes, and an agent can edit them. Missing files are generated in memory and written on the first change, so a vault without them is untouched until the owner customizes something.
- Cockpit writes go through their own whitelisted route (theme plus `[a-z0-9-]` dashboard names) rather than `write-source`, which only serves indexed items; dot-folders stay outside the index.
- Agent edits to `.brain/` keep the existing "touches a dot path" review rule: display configuration is low risk, but the guard predates it and stays strict.
- Widget options are read from hand-written YAML through zod with per-key fallbacks; a block that cannot be read is shown with its error and written back verbatim.
- Runtime style values go through CSS custom properties set by a ref (`styleVars`), never inline styles, to satisfy the shadcn lint; state uses `data-*` attributes.
- The PWA still starts at `/chat` (SPEC §5.1); the phone dock now leads with Home.
