# Slice: index-watch-sse

## Goal

The in-memory index of SPEC §3.1: items, link graph with resolution and backlinks, full text (MiniSearch),
problems (generic checks plus the vault's check command), a monotonic version, a chokidar watcher that
updates it, an event hub, and the SSE endpoint. Every query is privacy-filtered here, so no route can leak.

## Read

SPEC §1, §2 (all), §3.1, §3.2 (only "the watcher re-indexes and notifies clients"), §5.1 (private
filtering), §5.2, §5.5, §5.6, §5.7. `docs/decisions.md` (binding). Contracts: `server/src/vault/types.ts`,
`shared/src/vault.ts`, `shared/src/events.ts`, `shared/src/dates.ts`, `shared/src/wikilinks.ts`. Existing
code you build on (read it, do not change it): `server/src/vault/*` (scan, frontmatter, links, privacy,
globs, read-file) and `server/src/schema/*` (`parseBrainSchema`, `rulesOf`, `buildVaultModel`).
Test helper: `server/test/helpers/example-vault.ts` (`copyExampleVault`).

## You own

- `server/src/index/*.ts` (vault-index, links, problems, search, agenda, check-runner, watcher)
- `server/src/events/hub.ts`, `server/src/http/sse.ts`
- `server/test/index/*.test.ts`

## Interfaces (exact names)

```ts
// index/vault-index.ts
export interface IndexOptions {
  timezone: string;
  now?: () => Date; // injectable clock for tests
  checkRunner?: CheckRunner; // default: real runner; tests inject a fake
  checkDebounceMs?: number; // default 1000
}
export interface IndexChange {
  version: number;
  changed: Array<{ path: string; private: boolean }>;
}
export interface Visibility {
  includePrivate: boolean;
}
export class VaultIndex {
  static open(root: string, options: IndexOptions): Promise<VaultIndex>;
  readonly root: string;
  get version(): number;
  get model(): VaultModel;
  collections(v: Visibility): Collection[]; // with counts, nav order
  notesCount(v: Visibility): number;
  items(collection: string, v: Visibility): ItemSummary[] | null; // null = unknown collection; sorted by title
  notes(v: Visibility): ItemSummary[]; // items with no collection, sorted by path
  item(path: string, v: Visibility): Omit<ItemDetail, "history"> | null; // null = missing or hidden
  graph(v: Visibility): Graph;
  search(query: string, limit: number, v: Visibility): SearchResult[];
  agenda(from: string, to: string, v: Visibility): AgendaEntry[]; // calendar: includes done items
  today(v: Visibility): Omit<Today, "recent">; // read-api adds `recent` from git
  problems(v: Visibility): Problem[];
  file(path: string): VaultFile | undefined; // raw, unfiltered (server use only)
  isPrivatePath(path: string): boolean; // also true for a private file deleted since
  reload(paths?: string[]): Promise<IndexChange | null>; // re-read paths (all when omitted); null = nothing changed
  onChange(listener: (change: IndexChange) => void): () => void;
  close(): void;
}
// index/check-runner.ts
export interface CheckRunner {
  run(command: string, cwd: string): Promise<string[]>;
}
export function createShellCheckRunner(options?: { timeoutMs?: number }): CheckRunner; // sh -c, 30s, stdout lines
// index/watcher.ts
export function watchVault(
  index: VaultIndex,
  options?: { debounceMs?: number },
): { close(): Promise<void> };
// events/hub.ts
export class EventHub {
  subscribe(listener: (event: ServerEvent) => void): () => void;
  publish(event: ServerEvent): void;
}
// http/sse.ts — a Hono handler for GET /api/events (hono/streaming `streamSSE`)
export function eventsHandler(deps: { hub: EventHub; index: VaultIndex }): Handler;
```

## Rules

- **Build**: read `.brain/schema.json` (if present) with `parseBrainSchema`, compile rules, `scanVault`,
  `buildVaultModel`. Then derive everything else in memory. On `reload`, re-read the given paths with
  `readVaultFile` (a path that no longer exists is removed); if `.brain/schema.json` is among them, or no
  paths are given, rescan everything. If no file hash changed and nothing was added or removed → return null
  and keep the version. Otherwise rebuild the model and every derived structure (fine for a few hundred
  files), bump `version` by 1, notify listeners. Never throw on a bad file: it becomes a problem.
- **Links**: resolve with `linkKey` per `docs/decisions.md` (slug or path form, case-insensitive, duplicate
  → first by path). Backlinks = the reverse. `linkCount` = distinct items linked in either direction.
  `ItemDetail.links` = the item's links with `resolved`; `linked` = distinct linked items with direction flags.
- **Privacy** (`Visibility.includePrivate === false`): private items are absent everywhere (lists, counts,
  linked, graph nodes and their edges, search, agenda, stale, problems of private files, `resolved` of links
  pointing at them is null). In visible items: body lines matching `PRIVATE_LINE` are removed
  (`stripPrivateLines`), frontmatter fields whose source line contains `[private]` are dropped, `source` is
  null whenever anything was withheld, else the full content. Search must not match text that only appears
  in private lines or private items: index public text and private text as separate MiniSearch fields and
  only search the private ones when included.
- **Problems** (SPEC §5.7), recomputed on every change, ids stable (hash of kind + path + field + message):
  `unresolved-link` (`Unresolved link [[target]]`, with field and 1-based line), `duplicate-slug` (one per
  file: `Slug "x" is used by N files`), `frontmatter` (the parse error), `missing-required`, `enum-value`
  (`"swap" is not one of meetup, workshop, conference`), `wrong-type` (declared types only; a 4-digit
  integer is a valid date), `check` (one per output line of the schema's check command, run with the vault
  root as cwd after open and after changes, debounced; a line whose first token is an existing vault path
  followed by `:` or whitespace gets that `path`; a failing or timing-out command becomes one `check`
  problem saying so). New check results that differ from the previous ones bump the version and notify.
  Templates produce no problems.
- **Agenda/Today**: only full dates (`YYYY-MM-DD`) of fields with `agenda: true`, in visible items of
  collections. `today()`: entries from today to today + 13 days, plus overdue entries (date before today) of
  collections with a `doneField` whose item is not done; done items are excluded; sorted by day then title.
  `stale`: fields with `staleAfterDays`, value (partial allowed, by its last day) older than that many days,
  item not done, oldest first, max 5. `problemCount` = visible problems; `quickAddCollection` per decisions.
  `agenda(from, to)` returns every entry in the inclusive range, done ones flagged.
- **Graph**: nodes = visible items (not templates), edges = resolved links between visible items, deduped
  and undirected (source < target by path). `tags` = the item's `tags` field when it is a list of strings.
- **Search**: MiniSearch over title (boost 3), slug (boost 2), frontmatter values as text, body; prefix and
  fuzzy (0.2). Snippet: ~140 chars of public text around the first match, whitespace collapsed. Empty
  query → [].
- **Watcher**: chokidar on the root, `ignoreInitial`, ignore `.git` and every dot folder except `.brain`,
  `node_modules`, non-candidate paths; batch events for `debounceMs` (default 75) and call
  `index.reload(paths)`. Atomic saves (write temp + rename) must work.
- **SSE**: `?private=1` decides visibility per connection. On connect send `hello` with the current version;
  forward hub events, filtering `index.changed` to visible paths; a comment heartbeat every 25 s; unsubscribe
  on abort. The hub is fed by whoever wires the app; here, add `export function publishIndexChanges(index,
  hub): () => void` (in `events/hub.ts`) that turns `IndexChange` into `index` events (`changed` = paths).
  The SSE handler filters out private paths per connection using the `private` flag of each change.

## Tests that define done (`server/test/index/`)

1. `vault-index.test.ts` on `copyExampleVault()`: collections and counts with and without private; notes;
   `item()` of `contacts/marta-quiroga.md` (links resolved, `linked` both directions incl. a gathering and
   a task); link forms resolve (alias, heading, path, `.md`-less path, case); `[[sourdough]]` resolves to
   the first path and both files have a `duplicate-slug` problem; `[[nobody-here]]` is unresolved; every
   problem kind present in the fixture is produced (list them by kind and path); `today()` with a clock fixed
   at 2026-10-20 in UTC: agenda days and overdue entry exactly, done task excluded, stale list (private
   contact only with private on); `agenda()` includes the done task; graph edges; search by title, slug,
   field value and body text.
2. `privacy.test.ts`: with `includePrivate: false`, serialise the output of **every** query method
   (collections, notes, items of every collection, item of every visible path, graph, search for several
   words, agenda over a wide range, today, problems) and assert it contains none of: the private paths, the
   private slugs (`jonas-weber`, `diary`), and the text of every private line in the fixture (find them by
   reading the fixture, do not hard-code). With `includePrivate: true` they are reachable. `source` is null
   for files with private lines when private is off.
3. `reload-watch.test.ts`: `reload([path])` after editing a file bumps the version once and returns the
   path; unchanged content returns null; add and delete; editing `.brain/schema.json` changes collections;
   the watcher delivers a change within 2 s for a plain write and for an atomic rename; check-runner
   results (fake runner) become problems with paths, and changed results bump the version.
4. `sse.test.ts`: start the handler in a Hono app on a real port (`@hono/node-server`, port 0), read the
   stream with `fetch`: `hello` first, then an `index` event after a file change; a private path is not
   listed for a non-private connection and is for a private one.
5. `scale.test.ts`: 500 generated files in a temp dir index in under 1.5 s.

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
