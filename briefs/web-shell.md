# Slice: web-shell

## Goal

The frame every screen lives in: the layout of SPEC §5.1 on desktop and on a 390px phone, navigation built
from `/api/meta`, the private toggle, a typed API client with one TanStack Query hook per read endpoint, and
the SSE listener that keeps every open page live. Later slices fill the pages; you make them reachable.

## Read

SPEC §1 (principles 2, 3), §3.1–3.2 (index, SSE), §4.5 (only the entry points: what pre-fills the chat),
§5.1, §5.6 (only the shortcut), §5.9, §7 (PWA is a later slice: skip it). `docs/design.md` (Shell, Browse),
`docs/decisions.md` (routes, SSE rule). Contracts: `shared/src/api.ts` (route list and query schemas),
`shared/src/vault.ts` (response schemas), `shared/src/events.ts` (ServerEvent).

## You own

- `web/src/main.tsx`, `web/src/routes/__root.tsx`, and a **placeholder** for every route (each later slice
  replaces one): `routes/index.tsx` (Today), `routes/c.$name.tsx` (collection), `routes/items.$.tsx` (item,
  splat = vault path), `routes/notes.tsx`, `routes/graph.tsx`, `routes/problems.tsx`, `routes/chat.tsx`,
  `routes/browse.tsx` (Browse tab: implement it fully, it is yours).
- `web/src/components/shell/**` (app shell, top bar, breadcrumb, left nav, bottom tabs, sync status and
  conflict banner, private switch, chat pane frame).
- `web/src/components/chat/chat-panel.tsx`: a stub that shows the pre-filled draft and attachments read from
  the chat dock context (the real chat is Phase 2).
- `web/src/components/search/search-dialog.tsx`: a stub dialog opened by `⌘K` / the search button (the
  real palette is another slice).
- `web/src/lib/api.ts`, `web/src/lib/queries.ts`, `web/src/lib/private-mode.tsx`, `web/src/lib/sse.ts`,
  `web/src/lib/chat-dock.tsx`, `web/src/lib/search-dialog.tsx`, `web/src/lib/collections.ts`,
  `web/src/lib/format.ts`, and `web/test/**`.
- You may add shadcn components with `pnpm dlx shadcn@latest add <name>` only if the sandbox allows it;
  otherwise use what is in `web/src/components/ui/` (do not hand-edit those files) and say what you missed.

## Contracts you create (later slices depend on these names)

```ts
// lib/api.ts — fetch wrapper. Builds `/api/...` URLs, appends `private=1` when private mode is on,
// parses JSON with the shared Zod schema of the endpoint, throws ApiRequestError { status, code, message }
// on non-2xx (parse ApiErrorSchema). The fetch function is injectable for tests (no module mocking):
export interface ApiClient { get<T>(path: string, schema: z.ZodType<T>, query?: Record<string, string>): Promise<T>;
                             post<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<T>; }
export function createApiClient(options: { fetch?: typeof fetch; isPrivate: () => boolean }): ApiClient;
export function itemApiPath(path: string): string;   // "/api/items/" + segments URI-encoded
// lib/queries.ts — query keys always end with { private: boolean } so toggling refetches.
export const queryKeys = { meta, collectionItems(name), item(path), today, agenda(from, to), graph,
                           search(q), problems, changes(path?) };
export function useMeta(); useCollectionItems(name); useItem(path); useToday(); useAgenda(from, to);
export function useGraph(); useSearch(q); useProblems(); useChanges(path?: string);
// lib/private-mode.tsx — React context; off on every page load; never persisted.
export function PrivateModeProvider; export function usePrivateMode(): { isPrivate: boolean; setPrivate(v: boolean): void };
// lib/chat-dock.tsx — entry points pre-fill the chat (SPEC §4.5): they never send.
export function useChatDock(): { draft: string; attachments: string[]; isOpen: boolean;
  prefill(text: string, attachments?: string[]): void; setAttachments(paths: string[]): void;
  open(): void; close(): void; toggle(): void };
// lib/search-dialog.tsx
export function useSearchDialog(): { isOpen: boolean; open(): void; close(): void };
// lib/collections.ts — static palette-name → class maps (shadcn lint needs static classes):
export const collectionDotClass: Record<PaletteColor, string>;  // e.g. teal → "bg-collection-teal"
export const collectionTextClass: Record<PaletteColor, string>;
export function useCollection(name: string | null): Collection | undefined;   // from meta
// lib/format.ts — relativeAge("2026-02", today) → "8 months ago" etc. (partial dates allowed),
// formatDay("2026-10-24", today) → "Today" | "Tomorrow" | "Sat 24 Oct", formatCount.
```

## Behaviour

- **SSE** (`lib/sse.ts`, started once in the root): `new EventSource("/api/events" + (private ? "?private=1"
  : ""))`, reconnecting when private mode flips. EventSource must be injectable for tests (a factory in a
  context or a parameter). On `hello`: if its version differs from the last version seen → invalidate all
  queries. On `index`: remember the version, invalidate all queries (TanStack only refetches active ones).
  On `sync`: `setQueryData` the meta's `sync`. Ignore other event types for now (chat later). Parse every
  event with `ServerEventSchema`.
- **Desktop ≥ 1024px**: top bar (logo, breadcrumb from the current route, search button showing `⌘K`, sync
  status), left nav, main outlet, chat pane on the right using `components/ui/resizable.tsx`: resizable,
  `⌘J` collapses/expands it, an expand button makes it full width. 768–1023px: same, chat collapsed by default.
- **Phone < 768px**: header with logo, search button and a private lock toggle; bottom tabs Chat · Today ·
  Browse (Chat = `/chat`, Today = `/`, Browse = `/browse`), 44px+ targets, safe-area padding. The chat pane
  is not rendered on the phone; `/chat` renders `ChatPanel` full screen on every size.
- **Nav**: Today · Graph · one entry per collection from `meta.collections` (lucide icon by name in the
  collection colour — use `lucide-react`'s `DynamicIcon` or an icon map with a fallback; label; count in
  mono) · Notes (`meta.notesCount`) · Problems (badge `meta.problemCount`). Bottom: "Show private" switch.
- **Sync status**: `meta.sync.state` → dot + word; `conflict` → red banner under the top bar listing
  `conflictFiles`.
- `⌘K`/`Ctrl+K` opens the search dialog; `⌘J`/`Ctrl+J` toggles the chat pane. Visible focus everywhere,
  keyboard reachable nav, `aria-current` on the active entry.
- Placeholders show the route's name and, for item and collection, the param, so later slices start from a
  working route. Do not build those pages.
- Loading and error states: a skeleton while meta loads, a plain error panel with a retry button on failure.

## Tests that define done (`web/test/`, jsdom, @testing-library/react)

1. `api.test.ts`: URLs, `private=1` only when on, path encoding (`a b/c#d.md`), Zod parsing, error parsing.
2. `sse.test.tsx`: with a fake EventSource: `index` invalidates queries; `hello` with the same version does
   not, with a different one does; `sync` updates meta; flipping private mode reconnects with `?private=1`.
3. `shell.test.tsx`: renders nav from a meta fixture (collections in order with counts, Notes, Problems
   badge); toggling "Show private" changes the key of `useMeta` and refetches with `private=1`; conflict
   banner shows files; `⌘J` toggles the chat pane; `⌘K` opens the search dialog; `prefill` reaches the chat
   stub.
4. `format.test.ts`: `relativeAge` and `formatDay` incl. partial dates.
   Also: `pnpm exec vp -C web build` succeeds.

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
