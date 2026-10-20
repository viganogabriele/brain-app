# Slice: vault-core

## Goal

Read a vault from disk into `VaultFile` objects: scan with the ignore rules, a frontmatter reader that keeps
the exact text range of every key (the Phase 2 writer depends on it), links, privacy and readonly flags.
Data safety matters here: the writer will edit files using the ranges you compute, so they must be exact.

## Read

SPEC §2.1, §2.2, §2.3 (`ignore`, `private`, `readonly`), §3.1 (Index), §6 rule 1. `docs/decisions.md`.
Contracts: `server/src/vault/types.ts` (Range, FrontmatterEntry, ParsedFrontmatter, FileLink, VaultFile,
VaultRules, ScanResult), `shared/src/wikilinks.ts` (`parseWikilinks`, `slugOf`), `PRIVATE_LINE` in
`shared/src/index.ts`. The fixture is `examples/vault/` (read every file; it has CRLF, no trailing newline,
unicode, a nested value, a flow list, a trailing comment, an unparsable block, private items and lines).

## You own

- `server/src/vault/globs.ts`, `frontmatter.ts`, `links.ts`, `privacy.ts`, `read-file.ts`, `scan.ts`
- `server/test/vault/*.test.ts`
- `server/test/helpers/example-vault.ts`: `copyExampleVault(options?: { git?: boolean }): Promise<{ root:
  string; cleanup: () => Promise<void> }>` copies `examples/vault/` to a fresh temp dir; with `git: true`
  it runs `git init -b main`, `git add -A`, `git commit -m "initial"` there using the machine's configured
  git identity (do not set or override an identity). Later slices reuse it.

Do not touch anything else (see Rules).

## Interfaces to implement (exact names; you may add private helpers)

```ts
// globs.ts — gitignore-like: a glob without "/" matches the basename at any depth; with "/" it is
// relative to the vault root. picomatch with { dot: true }.
export interface CompiledRules {
  isIgnored(path: string): boolean; // ignore globs only
  isPrivatePath(path: string): boolean; // private globs
  isReadonly(path: string): boolean; // readonly globs
}
export function compileRules(rules: VaultRules): CompiledRules;

// frontmatter.ts
export function parseFrontmatter(content: string): ParsedFrontmatter;

// links.ts — frontmatter links (every string in a value, list items, and the raw text of nested values,
// with `field` = key) followed by body links (`field` = null). Offsets (`index`) are relative to the
// string they were found in.
export function extractLinks(frontmatter: ParsedFrontmatter, body: string): FileLink[];

// privacy.ts
export function hasPrivateLines(text: string): boolean;
/** Removes every line that matches PRIVATE_LINE, keeping the other lines and their endings intact. */
export function stripPrivateLines(text: string): string;

// read-file.ts
export function isTemplatePath(path: string): boolean; // basename starts with "_" or is "template.md"
/** True for a vault-relative path the index may contain: ends in .md, no segment starting with "." or
 *  equal to "node_modules", not ignored by the rules. Templates are candidates too. */
export function isCandidatePath(path: string, rules: CompiledRules): boolean;
export function toVaultFile(
  path: string,
  bytes: Buffer,
  mtimeMs: number,
  rules: CompiledRules,
): VaultFile;
/** Reads one file; null when the path is not a candidate or the file does not exist. */
export async function readVaultFile(
  root: string,
  path: string,
  rules: CompiledRules,
): Promise<VaultFile | null>;

// scan.ts — walks the tree (no symlink following), prunes dot folders, node_modules and ignored folders
// early, returns items and templates sorted by path.
export async function scanVault(root: string, rules: CompiledRules): Promise<ScanResult>;
```

## Frontmatter rules

- `present`: the first line (after an optional UTF-8 BOM) is exactly `---` (trailing spaces allowed).
  Closed by the next line that is exactly `---`. Not closed → `present: true, ok: false`, error set,
  `closeStart: -1`, body = whole content.
- Parse the block text with the `yaml` package (`parseDocument`, YAML 1.2 core schema, so `2026-10-14`
  stays a string; `2024` is a number; `true` a boolean). Any YAML error, duplicate key, or a non-mapping
  document → `ok: false` with the first error message. An empty block (`---\n---`) is ok with no fields.
- `fields`: top-level keys → string | number | boolean | null, or a list of those. A mapping, or a list that
  contains a mapping or a list, becomes `{ raw }` where `raw` is the exact source text of the value lines
  (without the key line's `key:` prefix for a block value; keep indentation).
- `entries`: one per top-level key, in file order. A key line starts at column 0 with a key followed by `:`.
  Continuation lines are the following lines that start with whitespace or with `-` (block sequences may be
  unindented in YAML), and blank lines that are followed by another continuation line. A comment-only line at
  column 0 ends the entry and belongs to none. `range` covers whole lines including their line endings;
  `lines` are 0-based line numbers. `block` covers both `---` lines and the closing line's ending (if the file
  ends right after `---` without a newline, up to the end). `closeStart` = offset of the closing `---`.
- `eol`: `\r\n` if the first line ends with CRLF, else `\n`.
- Ranges are character offsets into `content` (the decoded string, BOM included as one character).
- `body` = `content.slice(block.end)` when ok-or-closed, else the whole content.
- `hash` = sha256 hex of the raw bytes, `isPrivate` = frontmatter `private` is boolean `true` or a private
  glob matches; `isReadonly` from globs; `isTemplate` from the name.

## Tests that define done (`server/test/vault/`)

1. `frontmatter.test.ts`
   - For **every** `.md` file in `examples/vault/`: when `ok`, (a) `content.slice(e.range.start, e.range.end)`
     starts with `${e.key}:` for each entry; (b) entries do not overlap and lie inside the block; (c) parsing
     the concatenated entry texts with `yaml` yields the same plain values as `fields` for every non-raw key;
     (d) `content.slice(0, block.end) + body === content`.
   - Specific expectations: `contacts/lena-okafor.md` (single- and double-quoted values with `: `),
     `contacts/tomas-ekberg.md` (`tags: [] # …` → `[]`, `met: 2025-03` stays a string),
     `notes/garden-plan.md` (CRLF: `eol`, ranges include `\r\n`), `notes/scratch.md` (flow list, no trailing
     newline, unicode), `recipes/lentil-soup.md` (`nutrition` → `{ raw }` containing `kcal: 420`),
     `notes/broken-frontmatter.md` (`ok: false`, error set), `notes/about.md` (`present: false`), an
     unclosed block and a BOM-prefixed file (inline strings), an empty block, an unindented block list
     (`tags:\n- a\n- b`), a duplicate key (→ `ok: false`).
2. `links.test.ts`: the four link forms from the fixture (`[[slug]]`, `[[slug|alias]]` in
   `contacts/marta-quiroga.md`, `[[slug#heading]]` in `contacts/lena-okafor.md`, path form in
   `journal/garden.md` and `contacts/tomas-ekberg.md`); frontmatter links carry their `field` (`met`,
   `related`, `source`); links inside code are not returned.
3. `globs-scan.test.ts`: `scanVault` on a copy of the example vault with the rules from its
   `.brain/schema.json` (parse the JSON in the test; schema parsing proper is another slice): the item list
   (exact sorted paths), the template list (`_template.md` and `reading/books/template.md`), nothing from
   `.obsidian/`, `.brain/`, `tools/`, no `.txt`; `journal/diary.md` private by glob, `contacts/jonas-weber.md`
   private by frontmatter, `notes/manifesto.md` readonly; a basename glob (`*.base`-style) and a rooted glob
   both behave as specified; `readVaultFile` returns null for ignored, non-md and missing paths.
4. `privacy.test.ts`: `[private]` and `[PRIVATE]` lines removed, other lines and CRLF endings untouched.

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
