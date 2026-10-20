# Slice: web-views

## Goal

The read-only dashboard views: **Today** (`/`) and the **collection view** (`/c/$name`) with its Table,
Board and Calendar, plus the **Notes** list (`/notes`). One generic component per view, driven entirely by
the collection's fields and views from `/api/meta`: nothing may name a specific collection or field.

## Read

SPEC §1 (principles 2, 3), §5.2, §5.3, §5.9, §6 (only to know what Phase 4 will add: leave the drag and
the checkbox visible but inert, no writes now). `docs/design.md` (Today, Collection view), `docs/decisions.md`.
Contracts: `shared/src/vault.ts` (Collection, FieldDef, View, ItemSummary, Today, AgendaEntry, StaleEntry,
Commit), `shared/src/dates.ts`. Shell code you use but do not change: `web/src/lib/queries.ts`
(`useMeta`, `useCollectionItems`, `useNotes`, `useToday`, `useAgenda`, `queryKeys`), `web/src/lib/collections.ts`,
`web/src/lib/format.ts`, `web/src/lib/chat-dock.tsx` (`useChatDock().prefill`), `web/src/lib/private-mode.tsx`,
`web/src/components/ui/*`.

## You own

- `web/src/routes/index.tsx`, `web/src/routes/c.$name.tsx`, `web/src/routes/notes.tsx` (replace the placeholders)
- `web/src/components/today/**`, `web/src/components/collection/**`, `web/src/components/fields/**`
  (`FieldValueView`: renders any `FieldValue` by `FieldDef.type`: text, number, date with relative age and the
  exact value in a tooltip, enum pill, boolean, link chip with the target's title, list pills, `{ raw }` as a
  mono block; the item page slice reuses it)
- `web/test/views/**`

## Behaviour

- **Today**: cards per `docs/design.md`: Due and upcoming grouped by day (overdue first, warning colour),
  Getting stale (relative age, "Ask" → `prefill("Draft a message to [[slug]]", [path])`), Problems count
  (link to `/problems`), Recent changes (origin badge, subject, files in mono, relative time; Undo button
  rendered disabled with a tooltip "Phase 2"). Quick-add input shown only when `quickAddCollection` is set,
  disabled for now ("Coming with direct edits"). Done checkboxes visible, disabled. Below the cards on
  desktop: the month calendar over `useAgenda(firstOfMonth, lastOfMonth)` with every collection's entries
  coloured by collection.
- **Collection view**: header (icon in collection colour, label, count), toolbar with the view switch
  (only views the collection supports: its declared `views`, plus Table always, plus Board for any enum
  field or text field with ≤ 8 distinct values among the loaded items, plus Calendar when it has a date
  field with `agenda`), search within the collection (client-side over title and field values), a filter
  (field + value, any field), sort by any column (click header; default from the view's `sort`, `-` =
  descending; dates sort by value, empty last), "+ New" disabled. The active view, sort and filter live in
  the URL search params (TanStack Router `validateSearch` with Zod), so links and reloads keep them.
- **Table**: per `docs/design.md`: title column first (link to `/items/<path>`), then one column per field
  in `collection.fields` order except the title field; numeric columns draw an inline bar proportional to the
  column max (a `div` with a width class from a static scale of 0–100 % in 5 % steps, no inline styles);
  private items show a lock. Under 768px the table becomes a card list (title + summary fields).
- **Board**: columns = the enum's declared values in order (or the distinct values present, sorted), plus
  "(empty)" when some items have no value, and a column for values outside the declared list; cards show the
  title and summary fields and link to the item. Cards are not draggable yet.
- **Calendar**: month grid (desktop) or week list (phone) by the chosen date field; ‹ › and Today; only
  full dates; chips link to the item.
- **Notes**: a table of the items with no collection (`useNotes()` from `lib/queries.ts`): title, path
  in mono, link count; client-side search.
- Empty, loading (skeleton) and error states everywhere. 44px touch targets on the phone, keyboard reachable
  controls, visible focus, `aria-sort` on sorted headers.

## Tests that define done (`web/test/views/`, jsdom + @testing-library/react, data from fixtures shaped by

the shared schemas, the API client's injectable fetch — no module mocking)

1. `today.test.tsx`: grouping by day with overdue first, stale list and its Ask prefill, recent changes,
   quick-add only with `quickAddCollection`.
2. `table.test.tsx`: columns follow `collection.fields`, sorting asc/desc by clicking a header (dates, numbers,
   empty last), filtering, search, numeric bars present for number fields, private lock.
3. `board.test.tsx`: columns in declared enum order, "(empty)" and out-of-list columns, card counts.
4. `calendar.test.tsx`: items on the right days for a fixed month, partial dates excluded, month navigation.
5. `field-value.test.tsx`: every `FieldDef.type` and `{ raw }`.
6. `view-switch.test.tsx`: offered views for a collection with an enum, one with a ≤8-value text field, one
   with only text; URL search params round-trip.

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
