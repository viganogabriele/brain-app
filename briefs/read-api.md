# Slice: read-api

## Goal

The HTTP server of Phase 1: the Hono app with every read route of `shared/src/api.ts`, the git log reader
for Recent changes and History, static serving of the built web app, and `server/src/main.ts`, which wires
config, index, watcher, hub and server. Plus `pnpm demo`.

## Read

SPEC §3.1, §3.2 (origins in commit messages), §5.1 (private filtering on the server), §5.2 (Recent
changes), §5.4 (History), §7 (configuration; the header check and sync loop are Phase 3, not yours).
`docs/decisions.md` (commits and privacy, demo). Contracts: `shared/src/api.ts` (routes, query schemas,
ApiError), `shared/src/vault.ts`, `server/src/config.ts`. Build on (read, do not change):
`server/src/index/*`, `server/src/events/hub.ts`, `server/src/http/sse.ts`, `server/src/vault/*`,
`server/src/schema/*`, `server/test/helpers/example-vault.ts`.

## You own

- `server/src/http/app.ts`, `server/src/http/routes/*.ts`, `server/src/http/errors.ts`
- `server/src/git/log.ts`, `server/src/sync/status.ts` (Phase 1 stub, see below)
- `server/src/main.ts`
- `scripts/demo.mjs`
- `server/test/http/*.test.ts`, `server/test/git/*.test.ts`

## Interfaces (exact names)

```ts
// git/log.ts — read-only `git log`; a vault that is not a git repository yields [].
export function originOf(subject: string): Origin; // "app:" | "agent:" | "sync:" | "external:" prefix, else "other"
export function readLog(root: string, options: { path?: string; limit: number }): Promise<Commit[]>;
// sync/status.ts — Phase 1: a fixed status; Phase 3 replaces it with the sync loop.
export interface SyncStatusSource {
  get(): SyncStatus;
}
export function localSyncStatus(hasRemote: boolean): SyncStatusSource; // state "local" without remote, "idle" with
// http/app.ts
export interface AppDeps {
  config: Config;
  index: VaultIndex;
  hub: EventHub;
  sync: SyncStatusSource;
  readLog: typeof readLog;
  now?: () => Date;
}
export function createApp(deps: AppDeps): Hono;
```

## Rules

- Validate every query with the shared Zod schemas (`PrivateQuerySchema`, `SearchQuerySchema`,
  `AgendaQuerySchema`, `ChangesQuerySchema`); invalid → 400 `bad-request`. Errors always use `ApiError`.
- `GET /api/items/:path{.+}`: decode each segment; reject `..` segments and absolute paths (404). The
  response adds `history` = `readLog(root, { path, limit: 20 })`, privacy-filtered.
- `GET /api/collections/:name/items` → 404 `not-found` for an unknown name. `GET /api/notes` → `index.notes()`.
- `GET /api/today` = `index.today()` + `recent` = the last 10 visible commits.
- **Commit privacy** (with private off, per `docs/decisions.md`): drop private paths from `files`, drop
  commits whose files were all private, replace private paths in `subject` with `a private file`.
  Use `index.isPrivatePath` (it also knows deleted private files).
- `GET /api/meta`: `vaultName` = basename of the vault path, `today` via `todayIn(config.timezone)`,
  `agent: { enabled: false, providers: config.agentProviders }` in Phase 1.
- `GET /api/events` mounts `eventsHandler`.
- Static files: when `config.webDist` is set, serve it with `@hono/node-server/serve-static`, and fall back to
  `index.html` for any non-`/api` GET (SPA routes). Unknown `/api/*` → 404 JSON.
- `main.ts`: `loadConfig()`, open the index, start the watcher, `publishIndexChanges`, create the app,
  `serve({ fetch, hostname: config.host, port: config.port })`, log one line with the URL, close cleanly on
  SIGINT/SIGTERM. No other side effects (no git writes in Phase 1).
- `scripts/demo.mjs` (plain Node ESM, no dependencies): copy `examples/vault/` to `data/demo/vault` (fresh
  each run), `git init -b main`, one commit `external: demo vault` with the machine's configured identity,
  then start the server (`pnpm --filter @brain/server dev` with `VAULT_PATH` and `DATA_PATH=data/demo`) and
  the web dev server (`pnpm --filter @brain/web dev`) together, forwarding output and stopping both on
  Ctrl-C. Print the web URL.

## Tests that define done

1. `server/test/git/log.test.ts`: on a temp git repo with commits whose subjects use each origin prefix:
   order, `files`, `origin`, `undoable` (app and agent only), `path` filter, limit; a non-git folder → [].
2. `server/test/http/routes.test.ts` (`app.request`, example vault copy with git): every route's status
   and shape (parse the body with the shared response schema), 404s (unknown collection, unknown item,
   `..` path), 400 for a bad query, search results, agenda range, changes with `path`, today with a fixed
   clock.
3. `server/test/http/privacy.test.ts`: request **every** read route (every collection, every visible item,
   search for words that occur in private lines, agenda over a wide range, changes after a commit that
   touches a private and a public file) without `private=1`, and assert the raw response text contains no
   private path, no private slug and no private line text (read them from the fixture); with `private=1`
   they appear. Also a direct request for a private item without the flag → 404.
4. `server/test/http/static.test.ts`: with a temp `webDist` containing `index.html` and an asset: the asset,
   SPA fallback for `/c/contacts`, JSON 404 for `/api/nope`.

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
