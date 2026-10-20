# Slice: web-polish

## Goal

Fix six visual and usability issues the lead found by reviewing screenshots of every screen at 1280px and
390px against the example vault. No new features.

## Read

SPEC §5.1, §5.3, §5.4, §5.9. `docs/design.md`, `docs/decisions.md`. The current code of the files below.

## You own (only these)

- `web/src/components/item/**`, `web/src/components/markdown/**`, `web/src/components/fields/**`,
  `web/src/components/collection/**`, `web/src/components/shell/breadcrumb.tsx`, `web/src/routes/items.$.tsx`,
  `web/src/routes/c.$name.tsx`, and their tests under `web/test/**` (update tests whose assertions the
  changes make wrong; add tests for each change).

## Changes

1. **Duplicate title on the item page**: when the body's first non-blank line is a `# ` heading whose text
   equals the item title (trimmed, case-insensitive), do not render that heading in the body (the header
   already shows it). Only for display; never alter data.
2. **Breadcrumb**: on an item page show `Today › <Collection label> › <item title>` (notes:
   `Today › Notes › <title>`), using the item query already in the cache (`useItem`) and falling back to the
   path while loading; on a collection page `Today › <label>`. Truncate long titles with an ellipsis.
3. **Inline wikilinks in prose** (markdown renderer): render as normal inline links (text colour
   `text-primary`, underline on hover, visible focus ring), not as 44px chips. Inline links in running text
   are exempt from the touch-target rule; do not inflate line height. Keep the unresolved style.
4. **Text values containing wikilinks** (`FieldValueView`, any `text`/`list` value): render `[[...]]`
   occurrences as links to the resolved item (resolution via `useGraph()` nodes: slug → path/title,
   case-insensitive; path form too), unresolved as red text, the rest as plain text. Today a mixed field like
   `met: "[[some-slug]]"` in a contact shows raw brackets in the table.
5. **Phone collection toolbar** (< 768px): one row with the view switch as a compact segmented control and
   a "Filter" button that opens a bottom sheet (`components/ui/sheet.tsx`) holding search, filter, sort and
   group/date field selectors; "+ New" stays an icon button. Desktop unchanged. The table's first column
   header reads the title field's name, or "Title" when the collection has none.
6. **Phone calendar**: a single navigation row (‹ week › with the month name in the label, plus "Today");
   remove the duplicated month row on the phone.

## Tests that define done

One test per change in the existing test folders (jsdom; check rendered structure and classes, not pixels),
plus the whole suite and `vp check` green.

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
