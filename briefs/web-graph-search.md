# Slice: web-graph-search

## Goal

Three generic screens: the **Graph** (`/graph`, SPEC §5.5), the **⌘K search palette** (SPEC §5.6) and
**Problems** (`/problems`, SPEC §5.7). Read-only in this phase.

## Read

SPEC §5.5, §5.6, §5.7, §5.9, §4.5 (entry points pre-fill the chat). `docs/design.md` (Graph, Search,
Problems), `docs/decisions.md`. Contracts: `shared/src/vault.ts` (Graph, SearchResult, Problem, Collection).
Shell code you use but do not change: `web/src/lib/queries.ts` (`useGraph`, `useSearch`, `useProblems`,
`useMeta`), `web/src/lib/search-dialog.tsx` (`useSearchDialog`), `web/src/lib/chat-dock.tsx`,
`web/src/lib/collections.ts`, `web/src/components/ui/*` (`command.tsx` is shadcn's cmdk wrapper).

## You own

- `web/src/routes/graph.tsx`, `web/src/routes/problems.tsx` (replace the placeholders)
- `web/src/components/graph/**`, `web/src/components/problems/**`
- `web/src/components/search/search-dialog.tsx` (replace the stub; keep its export name and props)
- `web/test/graph/**`, `web/test/search/**`, `web/test/problems/**`

## Behaviour

- **Graph**: `react-force-graph-2d` (lazy-loaded route chunk), nodes coloured by collection (read the
  palette colours from the CSS variables `--collection-<name>` with `getComputedStyle` at mount; notes use
  `--collection-white`), radius from `linkCount`; filter chips per collection (with counts) and per tag
  (`node.tags`), toggling hides nodes and their edges; a search box that zooms/centres on the matching node;
  click: highlight neighbours, side card (title, collection, summary fields from the item when cheap —
  otherwise title, collection and per-collection link counts computed from edges, "Open"); double-click opens
  `/items/<path>`; `?focus=<path>` search param selects and centres that node on load. Touch: pan, pinch,
  tap = click. On the phone the side card is a bottom sheet (`components/ui/sheet.tsx`). Keep the graph
  logic (filtering, neighbour sets, link counts by collection) in pure functions in
  `components/graph/graph-model.ts` so it is unit-tested without canvas.
- **Search palette**: shadcn `CommandDialog`; debounced (150 ms) `useSearch(q)`; groups: Items (title,
  collection dot, path mono, snippet), Actions ("Go to <label>" for every collection, "New <label>" shown
  but disabled until Phase 4), and always last "Ask: <query>" → `prefill(query)` + open the chat (on the
  phone navigate to `/chat`). Enter on an item navigates to `/items/<path>`. Full screen on the phone.
  `useSearchDialog()` controls it; `⌘K` is already bound by the shell.
- **Problems**: grouped by file (path mono, link to the item; problems with `path: null` in an "Other"
  group), each row a kind pill, message, line/field when present, "Fix" → `prefill("Fix this problem in
  [[slug]]: <message>", [path])` + open the chat. Filter chips by kind with counts. Empty state.
- Loading, empty and error states; keyboard navigation (cmdk does it in the palette); 44px targets.

## Tests that define done

1. `web/test/graph/graph-model.test.ts`: filtering by collection and tag removes nodes and dangling edges,
   neighbour sets, link counts by collection, focus lookup.
2. `web/test/search/search-dialog.test.tsx`: results render grouped, "Ask: <query>" is last and pre-fills
   the chat, "Go to" actions navigate, debouncing (fake timers).
3. `web/test/problems/problems.test.tsx`: grouping by path with an "Other" group, kind filter, Fix prefill.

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
