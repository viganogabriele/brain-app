# Slice: web-item

## Goal

The **item page** (`/items/$` where the splat is the vault path), one page for every item, collection or
note (SPEC §5.4), read-only in this phase: header, properties, rendered body with wikilinks, Linked, History.
Plus the markdown renderer with the wikilink plugin that the chat will reuse.

## Read

SPEC §2.1, §2.2, §5.4, §5.9, §4.5 (only "[[slug]] becomes a chip" and "Ask about this"), §5.8.
`docs/design.md` (Item page), `docs/decisions.md`. Contracts: `shared/src/vault.ts` (ItemDetail, LinkRef,
LinkedItem, Commit), `shared/src/wikilinks.ts` (`parseWikilinks`, `linkKey`). Shell code you use but do not
change: `web/src/lib/queries.ts` (`useItem`, `useMeta`, `useGraph`), `web/src/lib/collections.ts`,
`web/src/lib/format.ts`, `web/src/lib/chat-dock.tsx`, `web/src/lib/private-mode.tsx`, `web/src/components/ui/*`.
Field rendering: `web/src/components/fields/field-value.tsx` exists if the web-views slice has merged;
if it does not exist in your worktree, write `web/src/components/item/property-value.tsx` yourself and say
so in your final message.

## You own

- `web/src/routes/items.$.tsx` (replace the placeholder)
- `web/src/components/item/**`
- `web/src/components/markdown/**`: `Markdown` (react-markdown + remark-gfm + `remarkWikilinks`) and
  `remark-wikilinks.ts`. Props: `{ text: string; resolve: (target: string) => { path: string; title: string }
  | null }`. Wikilinks become TanStack `Link`s to `/items/<path>` showing the alias or the target title;
  unresolved ones render as `text-destructive` with a dotted underline and a `title` "Unresolved link".
  Never render raw HTML from markdown.
- `web/test/item/**`, `web/test/markdown/**`

## Behaviour

- **Resolution** on the item page: from `ItemDetail.links` (`raw`/`target` → `resolved` path) and titles from
  `linked`. The renderer only knows the `resolve` callback.
- **Header**: title, collection badge (colour dot + label, links to `/c/<name>`), summary fields of the
  collection, lock if private, readonly badge, actions: "Ask about this" (`prefill("", [path])` then
  `open()`; on the phone navigate to `/chat`), "Open in graph" (`/graph?focus=<path>`), "Copy as context":
  builds one markdown block: `<file path="…">` + the item's body as shown (private lines already dropped by
  the server unless private mode is on) + `</file>`, followed by the same for each outgoing linked item
  (fetch them with the query client; skip ones that fail), and copies it with `navigator.clipboard`; a toast
  confirms the number of files.
- **Properties**: `collection.fields` order then any extra keys in `fields`; label = field name in mono;
  typed value rendering; empty values shown as a muted dash; nested `{ raw }` as a mono block. Read-only.
- **Body**: the markdown renderer. `frontmatterError` → a warning panel above the body.
- **Problems** of this item: a small list above the body when any, each with "Fix" (`prefill("Fix this
  problem in [[slug]]: <message>", [path])`).
- **Linked**: grouped by collection (notes last), each row: direction arrow (→ out, ← in, ↔ both), title,
  summary fields, link to the item.
- **History**: commits with origin badge, subject, relative time; Undo disabled with tooltip "Phase 2".
- Edit source: a disabled button for now. 404 → a "Not found or private" panel with a link to Today.
- Layout per `docs/design.md`: two columns ≥ 1024px, one column on the phone; 44px targets; keyboard.

## Tests that define done

1. `web/test/markdown/remark-wikilinks.test.tsx`: the four link forms render as links to the resolved
   path with alias or title, unresolved in red with the title attribute, links in code untouched, GFM tables
   render, raw HTML is not rendered.
2. `web/test/item/item-page.test.tsx` (fixture ItemDetail, injectable fetch): header, properties order and
   typed values, body with links, linked grouping and arrows, history, problems with Fix prefill, Ask about
   this prefill, 404 panel, Copy as context content (stub `navigator.clipboard` by assigning a fake object
   in the test).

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
