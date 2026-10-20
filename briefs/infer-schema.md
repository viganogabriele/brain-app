# Slice: infer-schema

## Goal

Turn scanned files plus the optional `.brain/schema.json` into a `VaultModel`: collections, their fields
and inferred types, titles, summaries, views, templates, labels, icons and colours. Nothing here may be
specific to any vault: everything comes from the files and the schema.

## Read

SPEC §1 (principles 3 and 7), §2 entirely, §5.3 (views), §5.9 (palette). `docs/decisions.md` (binding: the
collection rule, partial dates, colours). Contracts: `server/src/vault/types.ts` (VaultFile, ScanResult,
VaultRules, CollectionModel, VaultModel), `shared/src/vault.ts` (Collection, FieldDef, View, PALETTE),
`shared/src/dates.ts` (`parseVaultDate`), `shared/src/wikilinks.ts`. Fixture: `examples/vault/`.

## You own

- `server/src/schema/brain-schema.ts`, `server/src/schema/infer.ts`, `server/src/schema/model.ts`
  (you may add `server/src/schema/*.ts` helpers)
- `server/test/schema/*.test.ts`

Another worker is writing `server/src/vault/*` (scan, frontmatter) at the same time. Do not import from
those files. Your tests build `VaultFile` objects with a small local fixture helper in
`server/test/schema/fixtures.ts` that reads `examples/vault/` and parses frontmatter with the `yaml` package
directly (good enough for tests: fields only; ranges can be dummy values).

## Interfaces (exact names)

```ts
// brain-schema.ts
export const BrainSchemaSchema: z.ZodType<BrainSchema>;   // Zod 4; every key optional (SPEC §2.3 table)
export interface BrainSchema { … }                         // snake_case as in the file: group_by, stale_after_days
export function parseBrainSchema(text: string | null): { schema: BrainSchema | null; error: string | null };
export function rulesOf(schema: BrainSchema | null): VaultRules;   // missing lists → []

// infer.ts
export function inferFieldType(values: FieldValue[]): FieldType;

// model.ts
export function buildVaultModel(scan: ScanResult, schema: BrainSchema | null, schemaError: string | null): VaultModel;
```

## Rules

- **Schema file**: invalid JSON or a shape Zod rejects → `schema: null`, `error` = a one-line reason, and the
  app runs on inference alone. Unknown keys are ignored. `null` text (no file) → `{ schema: null, error: null }`.
- **Collections**: declared ones (folder = `folder` ?? name) plus inferred ones per the decision in
  `docs/decisions.md` (a folder other than the root, more than half of its direct items with a parseable
  non-empty frontmatter, or a template with a non-empty frontmatter). Only direct children are members.
  Name = last folder segment; on a clash between inferred names, the later folder (by path) is named with its
  full folder path, `/` replaced by `-`. A declared collection whose folder is missing still exists (0 items).
- **Order**: schema `order` first (unknown names ignored), then the remaining collections alphabetically.
- **Label** = schema `label` ?? the name with `-`/`_` as spaces and the first letter upper-cased
  (`reading-list` → `Reading list`). **Icon** = schema `icon` ?? `"folder"`. **Colour** = schema `color` if
  it is a palette name, else the first palette colour (PALETTE order) not used by any collection's explicit
  colour or by an earlier default, cycling when all are used.
- **Template**: `<folder>/_template.md`, else `<folder>/template.md`, else null.
- **Field types** (`inferFieldType`, over the non-empty values of a key across the collection's items;
  empty = null, "", []): all booleans → `boolean`; all numbers → `number`, except that 4-digit integers
  mixed with date strings make `date`; all strings that `parseVaultDate` accepts → `date`; all strings that
  are exactly one wikilink → `link`; any array → `list`; `{ raw }` or anything mixed → `text`; no values →
  `text`. Never `enum`: only the schema declares enums.
- A declared field takes its declared `type` (and `values` for enums); without `type` it is inferred.
  `required`, `staleAfterDays` (from `stale_after_days`) and `agenda` (default true, only meaningful for
  dates; false for non-date fields) come from the schema. `declared` tells which.
- **Field order**: declared fields in schema order, then the template's keys, then keys in order of first
  appearance across items sorted by path. Template values never decide types, except when no item has a
  value for a key: then a boolean, number or list value in the template decides it.
- **titleField** = schema `title` ?? `"title"` if any item has a non-empty `title` ?? `"name"` likewise ?? null.
  **titleOf(file)** = the collection's title field value, else `title`, else `name`, else the first `# `
  heading of the body, else the slug (SPEC §2.1). Notes use the same chain without the collection step.
- **summary** = schema `summary` (first 3) ?? the first two fields, in field order, that are not the title
  field, not the done field, not booleans, not `{ raw }`-only, and have at least one non-empty value.
- **views**: schema views mapped to the shared `View` (`group_by` → `groupBy`; a table's `sort` default null;
  a calendar's `field` = given or the first date field with `agenda`). Drop views that name a missing field
  or a board over a field that is not an enum and has more than 8 distinct values; if none remain → one
  table. **doneField** = schema `done` when that field exists.
- `collectionOf(path)` = the collection whose folder equals the path's directory, else null.
- `check` = schema `check` ?? null; `rules` = `rulesOf(schema)`.

## Tests that define done (`server/test/schema/`)

1. `brain-schema.test.ts`: the example schema parses; invalid JSON and a wrong shape (`"order": "x"`,
   `"views": [{"type": "pie"}]`) give `schema: null` and an error; missing file; `rulesOf`.
2. `infer.test.ts`: every branch of `inferFieldType` (booleans, numbers, dates of 3 precisions, 4-digit years
   mixed with dates, links, lists, raw, mixed, empty).
3. `model.test.ts` on `examples/vault/`: collection names and order exactly `tasks, contacts, gatherings,
   books, recipes`; `notes/` and `journal/` are not collections; folders and templates; colours (contacts
   teal as declared, the others the unused palette colours in order); labels and icons; field types:
   `recipes.servings` number, `recipes.vegetarian` boolean, `recipes.source` link, `recipes.tags` list,
   `recipes.nutrition` text, `gatherings.attendance` number, `gatherings.kind` enum with its values,
   `books.rating` number, `contacts.met` text, `contacts.last_seen` date with `staleAfterDays` 60 and
   `agenda` false; field order of `contacts`; titleField and titles (`contacts/sam-oduya.md` → slug,
   `notes/about.md` → its heading, `notes/scratch.md` → `Scratch`); summaries; views (books board by
   status, then table; gatherings table sorted `-date` and a calendar on `date`); `doneField` of tasks;
   `check` command. Also a model built with `schema: null`: inference alone still finds the five collections.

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
