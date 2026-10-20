# Slice: ops (Phase 4 server)

## Goal

The four dashboard operations of SPEC §6 on the server: `setField`, `createItem`, `writeSource`, `undo`.
Each one is validated, checked against the base hash, written atomically, and produces exactly one commit
through the git queue; nothing else in the file changes. **Tests first.**

## Read

SPEC §1, §3.2 (all), §6 (all), §2.3 (`readonly`, `required`), §5.7. `docs/decisions.md`. Contracts:
`shared/src/api.ts` (SetFieldRequest, CreateItemRequest, WriteSourceRequest, UndoRequest, WriteResult,
ApiError codes and HTTP statuses). Build on (read, do not change): `server/src/writer/*` (setField,
createItemContent, slugify — they already verify every write), `server/src/git/queue.ts`,
`server/src/index/vault-index.ts`, `server/src/http/app.ts`, `server/src/http/errors.ts`,
`server/src/http/routes/undo.ts` (being written in parallel by the agent-runs slice: `POST /api/ops/undo` is not yours, do not
duplicate it), `server/test/helpers/example-vault.ts`.

## You own

- `server/src/ops/service.ts`, `server/src/http/routes/ops.ts` (`registerOpsRoutes(app, deps)`; the lead wires it)
- `server/test/ops/*.test.ts`

## Rules (each operation, inside one `queue.run` job so nothing interleaves)

1. `queue.blocked` → 423 `sync-blocked`. Pull first (`queue.pull()`, a no-op without remote); if it fails
   → 423.
2. Resolve the path (no `..`, must be an indexed item, not a template); hidden by privacy (request without
   `?private=1` on a private item) → 404. `readonly` file → 403. For `setField` on a `{ raw }` key → 403.
3. Read the file from disk now and compare its sha256 with `baseHash` → 409 `conflict` on mismatch.
4. Compute the new content with the writer; a refusal → 422 `invalid` (`readonly` refusal → 403).
5. **Validate**: index the new content in isolation (the same problem rules as the index: required fields,
   enum values, declared types, frontmatter parse) and refuse with 422 when it has a problem of those kinds
   that the old content did not have, naming it ("status: \"x\" is not one of raw, draft, ready").
6. Write atomically (temp file in the same directory + rename, preserving the file mode), then
   `queue.commitPaths([path], "app: <operation> <path>")` (`setField`, `createItem`, `writeSource`), then
   `index.reload([path])`, then `queue.push()` without waiting for it to finish before responding.
   If the commit fails, restore the previous bytes and report 500.
7. Respond `WriteResult` with the commit and the new hash.

- `createItem(collection, fields)`: unknown collection → 404; the title field (collection `titleField`, else
  `title`) must be a non-empty string → 422; slug = `slugify(title)`, empty → 422; refused (422) if any item
  or template anywhere has that slug (case-insensitive); required fields must be present and non-empty →
  422 naming them; content from `createItemContent(template content | null, fields, declared field
  names)`; path = `<folder>/<slug>.md`.
- `writeSource(path, content, baseHash)`: the whole content as given; same hash check and validation.
- Exactly one commit per successful operation; a refused operation leaves no commit, no file change, and
  the clone clean.

## Tests that define done (write them first; temp vault with git)

1. setField on every field type of the example collections (text with `: `, number, date, enum, boolean,
   link list, null): one commit `app: setField <path>`, the bytes outside the key's lines identical, the index
   shows the new value, `git status` clean.
2. 409 on a stale `baseHash` (file edited after the client read it), with no commit and the file intact.
3. 422 for an enum value outside the list, a wrong type, a missing required field (setting it to null), a
   bad key; 403 readonly file and nested key; 404 private item without the flag; 423 while blocked.
4. createItem from a template (placeholders blanked), without a template, duplicate slug (including a slug
   that only differs by case), empty title, missing required field; the new file appears in its collection.
5. writeSource: one commit, exact content; 409 stale; 422 when it breaks the frontmatter.
6. Concurrency: two setField calls on the same file with the same baseHash → one succeeds, the other 409.
7. Through HTTP (`app.request`): status codes and `ApiError` bodies for each case above.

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
