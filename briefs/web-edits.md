# Slice: web-edits (Phase 4 web)

## Goal

The direct edits of SPEC §6 in the dashboard: property editing, board drag, calendar drag, task checkbox
and quick add, "+ New" with required fields, "Edit source" with CodeMirror, and Undo in Recent changes and
History. Every edit calls the server operation with the hash the user was looking at, shows a pending state,
and then shows what the index says (no optimistic state beyond a pending indicator, SPEC §3.2).

## Read

SPEC §3.2 (consistency rules), §5.2, §5.3, §5.4, §6, §5.8 (what stays chat-only). `docs/design.md`,
`docs/decisions.md`. Contracts: `shared/src/api.ts` (ops requests, WriteResult, ApiError codes).
Web code you build on: `web/src/lib/api.ts`, `web/src/lib/queries.ts`, `web/src/components/fields/**`,
`web/src/components/item/**`, `web/src/components/collection/**`, `web/src/components/today/**`,
`web/src/components/ui/*`.

## You own

- `web/src/lib/ops.ts` (mutation hooks: `useSetField`, `useCreateItem`, `useWriteSource`, `useUndo`;
  on success invalidate the affected queries; on 409 refetch and toast "Changed elsewhere — showing the latest
  version"; on 422/403/423 toast the server's message)
- `web/src/components/edit/**` (field editors by type, the New-item dialog, the source editor)
- edits inside `web/src/components/item/**`, `collection/**`, `today/**`, `fields/**` to wire the controls
- `web/test/edit/**`

## Behaviour

- **Properties**: each field becomes an inline editor by `FieldDef.type`: text input, number input, date
  picker (native `<input type="date">`, keeps `YYYY-MM-DD`; partial dates stay text inputs), enum select
  (declared values), boolean switch, link picker (a combobox over `useGraph()` nodes writing `"[[slug]]"`),
  list editor (chips + add; link lists use the same picker). Save on blur/Enter, Escape cancels. Nested
  `{ raw }` values and `readonly` files stay read-only with a lock and "Edit through the chat". Each save is
  one `setField` with the item's `hash`.
- **Board drag**: dragging a card to another column sets the group field (`@dnd-kit/core`, which works with
  touch; keyboard drag supported). While pending, show a toast previewing the write ("status: raw → draft");
  the card moves only after the index confirms.
- **Calendar drag**: drag an item chip to another day → `setField(dateField, "YYYY-MM-DD")`; the phone week
  list supports long-press drag or a "Move to…" date action.
- **Task checkbox**: items of collections with a `doneField` get a working checkbox (Today and the table).
- **Quick add** on Today: a title → `createItem(quickAddCollection, { <titleField>: title })`.
- **"+ New"**: a dialog with the title field and every `required` field (typed editors), creating the item
  and navigating to it.
- **Edit source**: desktop only (≥ 1024px); CodeMirror 6 with markdown mode, dark theme from the tokens;
  enabled only when `ItemDetail.source` is not null; Save → `writeSource` with the hash; Cancel discards.
- **Undo**: in Recent changes (Today) and History (item page), on commits with `undoable: true` →
  `POST /api/ops/undo`; disabled while pending; 409 → toast "Cannot undo: a later change touches the same
  lines".

## Tests that define done (`web/test/edit/`, jsdom, injectable fetch)

One test per control: the request body (path, key, value, baseHash), pending state, refetch after success,
the 409 toast and refetch, the 422 message, read-only for nested values and readonly files, keyboard save
and cancel; board drop with the keyboard sensor; New dialog requires the required fields; Edit source
disabled when `source` is null.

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
