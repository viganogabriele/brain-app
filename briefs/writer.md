# Slice: writer

## Goal

The line-level frontmatter writer of SPEC §6: `setField` and `createItem` as **pure functions** over file
content. They change only the lines of the key they own and leave every other byte identical, and they never
produce a file they cannot read back. This is the most data-sensitive code in the app. **Write the tests
first** (the full test files, run them red), then the implementation, and verify every write internally.

## Read

SPEC §1 (principles 1, 5), §2.1 (flat frontmatter), §2.2 (templates, links), §6 (all of it). `docs/decisions.md`.
Code you build on (read, do not change): `server/src/vault/frontmatter.ts` (`parseFrontmatter`: exact
`range` of every key, `block`, `closeStart`, `eol`; `ok: false` when a block cannot be safely ranged),
`server/src/vault/types.ts`, `shared/src/api.ts` (`WritableValue`), `shared/src/wikilinks.ts`. Fixture:
every file of `examples/vault/` (CRLF, no trailing newline, unicode, quoted values, a flow list, a trailing
comment, nested values, an unparsable block, files without frontmatter, templates with placeholders).

## You own

- `server/src/writer/format.ts`, `server/src/writer/set-field.ts`, `server/src/writer/create-item.ts`,
  `server/src/writer/slug.ts`
- `server/test/writer/*.test.ts`

## Interfaces (exact names)

```ts
// format.ts — YAML text for a value, in the vault's style (SPEC §6 rule 2).
export function formatScalar(value: Scalar): string; // "" for null/""
export function formatEntry(key: string, value: WritableValue, eol: "\n" | "\r\n"): string; // whole lines, ending with eol
// set-field.ts
export type WriteRefusal = { code: "readonly" | "invalid"; message: string };
export type WriteOutcome = { ok: true; content: string } | { ok: false; refusal: WriteRefusal };
export function setField(content: string, key: string, value: WritableValue): WriteOutcome;
// slug.ts
export function slugify(title: string): string; // "" when nothing usable remains
// create-item.ts
export function isPlaceholder(value: FieldValue): boolean;
export function createItemContent(
  template: string | null,
  fields: Record<string, WritableValue>,
  declaredFields: string[],
): WriteOutcome;
```

## Rules

- **Formatting** (`formatEntry`): `null`, `""` → `key:` (no trailing space). Booleans `true`/`false`. Finite
  numbers as JavaScript prints them (non-finite → refusal by `setField`). Strings: plain when that is safe,
  else double-quoted with JSON escaping (`JSON.stringify`, which is valid YAML). Safe = does not contain
  `: ` or ` #`, does not start with `[`, `{`, `"`, `'`, `#`, `&`, `*`, `!`, `|`, `>`, `%`, `@`, `` ` ``,
  `- ` or `? `, has no leading/trailing whitespace, no newline, does not end with `:`, and parsing
  `key: <text>` with the `yaml` package (core schema) gives back exactly the same string (so `true`, `12`,
  `null`, `~`, `0x1` and `1e3` get quoted). Lists: empty → `key: []`; else a block list, two-space indent,
  strings always double-quoted (`  - "[[slug]]"`, `  - "design"`), numbers and booleans plain.
- **setField**: parse with `parseFrontmatter`.
  - No frontmatter (`present: false`): prepend `---<eol>` + entry + `---<eol>` (eol = the file's, `\n` for an
    empty file); the original content follows unchanged.
  - `present && !ok` → refusal `invalid` ("The frontmatter cannot be edited safely: <error>").
  - Existing key whose value is `{ raw }` → refusal `readonly` ("Nested values are edited through the chat").
  - Existing key: replace exactly `entry.range` with the new entry text. If the old entry was one line and
    ended with a comment (` # …` outside quotes) and the new entry is one line, keep the comment.
  - New key: insert the entry at `closeStart`.
  - Use the file's `eol` for the new lines. A file whose last line has no line ending stays that way unless
    the edit itself is on that line (it is inside the block, so it never is).
  - **Verify before returning**: re-parse the result; it must be `ok`; the key must read back as the intended
    value (null for `""`); every other key's value must equal its value before; the text before the replaced
    (or inserted) range and the text after it must be byte-identical to the original. Any failure → refusal
    `invalid` ("Could not write <key> safely"), never a broken file.
  - Key must match `/^[A-Za-z_][\w-]*$/` → else `invalid`. Values must be scalars or lists of scalars
    (enforced by the type; also reject non-finite numbers).
- **slugify**: NFKD, drop combining marks, lowercase, ASCII letters and digits kept, every other run of
  characters → one `-`, trimmed of `-`, at most 80 characters (cut at a `-` when possible).
- **createItemContent**: with a template: start from the template's exact content; for each template key that
  is a placeholder (`isPlaceholder`: a string equal to `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, or containing `|`)
  and not in `fields`, set it to null; then apply `setField` for each entry of `fields` in order. The body
  is kept. Without a template: `---\n`, one empty entry per `declaredFields` name not in `fields`, then the
  given fields, `---\n`, nothing else. Any refusal propagates. (Slug choice, uniqueness and required fields
  are checked by the caller, not here.)

## Tests that define done (write them first)

1. `format.test.ts`: a table of values → exact text: plain words, `Head of data`, `Designer: product`
   (quoted), `[[slug]]` (quoted), `true`/`12`/`2026-10-20`/`null`/`~` as strings (quoted except the date,
   which round-trips as a string), unicode (`caffè 東京 🍞` plain), a newline (quoted with `\n`), leading
   space, `#tag`, `a #b`, `x:` ; numbers, booleans, null, `[]`, lists of links and of numbers.
2. `set-field.property.test.ts`: for **every** `.md` file under `examples/vault/` **and**, when the
   environment variable `BRAIN_TEST_VAULT` is set, every `.md` file under that directory (the same test
   code; the lead runs it against a copy of a real vault): for every key of every `ok` frontmatter, and for
   one new key, apply `setField` with each of: a plain string, a string with `: `, a list of two links, an
   empty list, a number, a boolean, null, a unicode string. Assert: outcome ok (or `readonly` exactly for
   `{ raw }` keys); prefix and suffix outside the edited range byte-identical; the key reads back as the
   value; every other key unchanged; the line ending style of the new lines equals the file's. Then set the
   key back to its original value and assert the other keys are still unchanged. For files with
   `present: false`, assert the prepended block and that the original content follows byte-identical. For
   `ok: false` files, assert the `invalid` refusal and that nothing is returned.
3. `set-field.test.ts`: trailing comment kept (`contacts/tomas-ekberg.md` `tags`), CRLF
   (`notes/garden-plan.md`), no trailing newline (`notes/scratch.md`), BOM file (inline), replacing a
   block list by a scalar and back, nested key refusal (`recipes/lentil-soup.md` `nutrition`), bad key,
   non-finite number, unparsable block refusal.
4. `create-item.test.ts`: from each template in `examples/vault/` (placeholders blanked, given fields set,
   body kept, result parses and reads back), without a template, a refusal propagating; `slugify` cases
   (accents, `Ünïcödé`, emoji only → "", punctuation runs, 100-character titles).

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
