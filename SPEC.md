# brain-app: specification

A self-hosted, chat-first interface to a second brain: a git repository of markdown files. You talk to the
brain through a chat backed by a coding agent (Claude Code, Codex as fallback); a dashboard shows the same
files as live, browsable views. The app holds no knowledge of its own and knows nothing about any particular
vault: it reads the folders, the frontmatter and the links it finds.

This document is the single source for what the app is and how it is built. Anyone (human or agent)
building it reads this first.

Status: v2, 2026-10-20. Replaces v1 (domain-specific dashboard).
> **Status:** The dashboard, vault index, git sync, direct edits, tasks, cockpit/spaces, and OIDC/Tailscale
> deployment are implemented. Section 4 (embedded Chat / headless agent runs) and the chat items in §9/§12
> are **not implemented** in the current codebase.

---

## 1. Principles

When a feature conflicts with one of these, the principle wins.

1. **The files are the only source of truth.** Everything the app shows is read from the vault; everything
   it changes is written to the vault as markdown and committed. Delete the app and nothing is lost.
2. **Chat is the main interface.** Any create, edit or question works by talking to the agent, from a
   phone, in plain language. A dashboard control exists only where a visual is clearly better than a
   sentence: scanning a list, moving a card, ticking a task, seeing a graph.
3. **The dashboard is a view, not an application.** It renders whatever collections the vault contains. A
   new folder, a new field or a renamed status shows up without a code change. No screen is written for a
   specific folder, field or person.
4. **One write path.** Dashboard edits, agent edits, laptop pushes and hand edits all end as commits on the
   same clone; the index is rebuilt from the files and every open client is told. No interface has state
   the others cannot see.
5. **Surgical writes.** A dashboard edit changes only the lines it owns and leaves the rest of the file
   byte-for-byte identical.
6. **Every change is a commit**, so every change can be seen and undone.
7. **Generic by construction, not by configuration.** The app infers what it can from the files. The only
   configuration is one optional file in the vault (§2.3). No settings screen, no plugin system, no
   per-user customisation beyond that file.
8. **Single user, private, free to run.** One person, reachable only over their private network, AI through
   the subscriptions they already pay for.

---

## 2. The vault contract

What the app expects from a vault, and nothing more. A vault that is just a folder of markdown files in a
git repository already works; the optional parts make it better.

### 2.1 Files and items
- Every `.md` file is an **item**. Ignored by default: dot-folders (`.git`, `.obsidian`, `.brain`, …),
  `node_modules`, files whose name starts with `_`, files named `template.md`, any non-markdown file.
  `.brain/schema.json` can add ignore globs.
- **Slug** = filename without `.md`. Slugs must be unique across the vault; a duplicate is a problem
  (§5.7), not a crash.
- **Title** = frontmatter `title`, else `name`, else the first `# ` heading, else the slug in plain words
  (`spring-meetup-2026` reads "Spring meetup 2026"). A collection can
  name a different title field (§2.3).
- **Frontmatter**: optional YAML block at the top. The app reads flat keys only: strings, numbers,
  booleans, dates and lists of scalars. Nested objects are shown as raw text and never edited.

### 2.2 Collections, links, privacy
- A **collection** is a folder whose direct `.md` files mostly have frontmatter, or that has a template
  with frontmatter, or that is declared in the schema. Name = the folder's last segment (`linkedin/ideas` →
  `ideas`). Every other file is a **note**.
- **Field types are inferred** from the values across a collection: boolean, number, date (`YYYY`,
  `YYYY-MM`, `YYYY-MM-DD`), link (`[[slug]]`), list, text. The schema can declare a type, and an `enum` with
  its allowed values; inference never invents an enum.
- **Templates**: `<folder>/_template.md` or `<folder>/template.md`. New items are created from it. Without
  one, a new item gets the collection's declared fields, empty.
- **Links**: `[[slug]]`, `[[slug|alias]]`, `[[slug#heading]]` and `[[path/to/file]]`, in frontmatter values
  or in the body. Edges are undirected for display; the item page shows both directions.
- **Private**: an item with `private: true` in its frontmatter, any file matched by the schema's `private`
  globs, and any line containing `[private]` (case-insensitive). Except for the explicitly private chat workspace (§4.5), private content is hidden unless "Show
  private" is on (§5.1).

### 2.3 `.brain/schema.json` (optional)
One JSON file (JSON so stdlib-only tools in the vault can read it too). It refines inference; it never
duplicates what inference gets right. Every key is optional.

```json
{
  "collections": {
    "people": {
      "label": "People", "icon": "users", "color": "teal", "title": "name",
      "summary": ["role", "org"],
      "fields": { "name": { "required": true },
                  "last_contact": { "type": "date", "stale_after_days": 90 } },
      "views": [{ "type": "table", "sort": "-last_contact" }]
    },
    "ideas": {
      "folder": "linkedin/ideas",
      "fields": { "status": { "type": "enum", "values": ["raw", "draft", "ready"], "required": true } },
      "views": [{ "type": "board", "group_by": "status" }, { "type": "table" }]
    },
    "tasks": { "done": "done", "fields": { "due": { "type": "date" } } }
  },
  "order": ["tasks", "people", "events", "ideas", "posts", "projects"],
  "ignore": ["tools/**", "*.base"],
  "private": ["memories.md", "private/example.md"],
  "readonly": ["work/cv.md"],
  "check": "python3 tools/brain.py check"
}
```

| Key | Meaning |
|---|---|
| `collections.<name>.folder` | folder, when it differs from the name |
| `label`, `icon`, `color` | display only. Icon = a lucide name; color = a palette name (§5.9). Defaults: name in title case, a generic icon, the next palette colour |
| `title` | field used as the item title |
| `summary` | up to three fields shown under the title in lists, cards, link chips. Default: the first two non-empty scalar fields |
| `fields.<f>.type` | `text`, `number`, `boolean`, `date`, `enum`, `link`, `list` |
| `fields.<f>.values` | allowed values of an `enum`, in display order (board columns) |
| `fields.<f>.required` | checked by Problems (§5.7) and asked for on create |
| `fields.<f>.stale_after_days` | items whose date is older than this appear in Today › Getting stale |
| `fields.<f>.agenda` | `false` keeps this date field out of Today and the calendar (default `true`) |
| `done` | a boolean field meaning "finished": shown as a checkbox, finished items leave Today |
| `views` | the collection's views, first one is the default (§5.3) |
| `order` | order of collections in the navigation. Default: alphabetical |
| `ignore`, `private`, `readonly` | globs. `readonly` files get no edit controls and the agent is told not to touch them; an agent change that touches one always needs review (§4.4) |
| `check` | optional command the vault provides for its own rules. Its output lines appear in Problems (§5.7) |

### 2.4 Agent entry point (recommended)
An `AGENTS.md` at the vault root (and a `CLAUDE.md` containing only "Read AGENTS.md") tells any agent how
this vault is organised: what to read first, where things go, how to link, which command checks the vault.
The app does not replace it; it only adds the few rules of §4.3. Reusable prompts (braindump, write a post,
weekly review) live in the vault too, as agent skills or sections of `AGENTS.md`, never in the app.

### 2.5 Tasks
Tasks are application-owned records in `DATA_PATH/app.db`. They have a title, notes, due date,
priority, completion state and a revision for conflict detection. Tasks and Today create and update
these records through `/api/tasks`; they do not write Markdown or create git commits. Existing visible
task collections are imported once without deleting their source files. Vault files remain the source
of truth for notes and other collection items. Backups must include the application database.

---

## 3. Architecture

### 3.1 One process, one clone
```
 laptop / any editor ──push/pull──► git remote (private) ◄──pull/push── server
                                                                         │
                                                       VAULT_PATH (git clone, owned by the app)
                                                          ▲          │ chokidar
                         agent worktrees ──merge──────────┤          ▼
                         dashboard writes ──commit────────┤      index (memory) ──SSE──► every client
                         remote pull ─────────────────────┘          │
                                                              HTTP API (read)
                                          DATA_PATH/app.db: chat threads, runs, preferences
```
- **Index**: on start the app reads every item and builds, in memory: items (path, slug, collection,
  frontmatter, body, content hash), the link graph, inferred field types, a full-text index and the problem
  list. A few hundred files index in well under a second; nothing about the vault is cached on disk.
- **Watcher**: chokidar on `VAULT_PATH`. A changed file is re-parsed, the index updated, and an SSE event
  `{version, changed: [paths]}` sent to every client, which refetches what it shows. A client that
  reconnects with an old `version` refetches everything.
- **Git queue**: every git operation (commit, merge, revert, pull, push) runs through one serialised queue
  in the server process. Nothing touches the clone outside it.
- **App database** (SQLite, `DATA_PATH/app.db`): chat threads and messages, agent runs (provider, model,
  status, worktree, resulting commit), preferences. Nothing that describes the world. Deleting it loses chat
  history only.

### 3.2 The write path
Every change, whatever its origin, follows the same steps:
1. A change is produced: a dashboard operation (§6), an agent run merged from its worktree (§4.4), a pull
   from the remote, or a hand edit on the server.
2. It lands in `VAULT_PATH` and is committed through the git queue, with the user's configured git
   identity. Commit messages carry the origin as a prefix (`app:`, `agent:`, `sync:`, `external:`), which is
   how the UI tells sources apart; no AI attribution trailers, ever.
3. The watcher re-indexes and notifies clients. Clients never patch their own state optimistically beyond a
   pending indicator: what they show always comes from the index. (A card dropped on another board lane
   or calendar day waits there, marked pending, until the index confirms the write or it is refused.)

Consistency rules:
- **Optimistic concurrency.** Every dashboard write carries the content hash of the file the user was
  looking at. If the file changed since, the write is refused (HTTP 409), the client refetches and shows
  the new value. No silent overwrite.
- **Stray edits are committed.** On every sync tick, uncommitted changes in the clone that the app did not
  make are committed as `external: <files>`, so the clone is always clean before a pull.
- **Pull** (`git pull --rebase`) every 60 seconds and before every write; **push** after every commit, with
  retry. Without `GIT_REMOTE` the app runs local-only (laptop use).
- **Conflicts**: if a rebase fails, the app aborts it, stops writing, and shows a red banner with the
  conflicting files. It never resolves a conflict on its own.
- **Undo** = `git revert` of one app or agent commit, through the queue. If a later commit makes the revert
  conflict, the app says so and does nothing.

---

## 4. Chat: the core _(not implemented)_

> **Not implemented:** The embedded chat subsystem and headless agent runner described in this section do
> not exist in the current codebase. Agents currently edit the vault directly via git/CLI outside the app.

### 4.1 What it does
The chat answers questions about the vault, creates and edits items, and carries out multi-file work
("I met Marta Quiroga at the River City data meetup, she works on data at Lumen Labs, add her and link the
event"). It works the same from the desktop pane and the phone, and a run keeps going on the server if the phone locks: the
result is there when the chat is reopened.

### 4.2 Providers
The agents are the CLIs the user already pays for, run headless on the server. No API keys, no other
providers (free API tiers may train on inputs; the vault holds private data).

| | Claude Code (primary) | Codex (fallback) |
|---|---|---|
| Run | `claude -p --output-format stream-json --verbose` | `codex exec --json -C <worktree> -s workspace-write` |
| Model | `--model sonnet` by default; `--model opus --fallback-model sonnet` when the user picks Opus. Aliases always resolve to the latest models, so no version is hard-coded | Codex's configured default; `CODEX_MODEL` overrides |
| Continue a thread | `--resume <session_id>` | `codex exec resume <session_id>` |
| Tools | Scoped `Read(./**)` and `Edit(./**)`, with Glob/Grep; shell, hooks, project settings and MCP disabled; credential and git paths denied | sandbox `workspace-write`, network off |
| Extra instructions | `--append-system-prompt` (§4.3) | prepended to the prompt |

- **Model choice** is a chip in the composer: Sonnet (default, fast, light on limits) or Opus (long
  writing, restructuring, anything the user wants done carefully). It sticks per thread.
- **Fallback**: if Claude Code fails before finishing with a usage-limit, authentication or availability
  error (non-zero exit or an error result in the stream), the app discards that run's worktree and re-runs
  the same turn with Codex in a fresh worktree. Sessions are not portable, so the Codex session is seeded
  with the thread's recent messages. The chat shows "via Codex: Claude limit reached" and the thread stays on
  Codex until the reported reset time (30 minutes if none) or until the user switches back. Errors that are
  not about availability (a bad edit, a failed check) do not trigger fallback.
- **One run at a time.** A message sent during a run is queued. The user can stop a run; its worktree is
  discarded.
- The exact flags are verified against the installed CLI versions during implementation; the behaviour
  above is the contract.

### 4.3 What the agent is told
The agent runs inside a git worktree of the vault, so it reads the vault's own `AGENTS.md` / `CLAUDE.md`
and skills natively. The app appends only:
- today's date and the user's timezone;
- the items attached to the message (the page the user is on, or chips they added): paths, not contents;
- never run git; edit files only inside the working directory;
- keep frontmatter flat and in the vault's style; link with `[[slug]]`;
- in replies, refer to vault items as `[[slug]]` so the chat can link them;
- the `readonly` paths, which must not be modified;
- the check command, if any, which the server runs using trusted code; the agent must not execute it.

### 4.4 How changes land
1. Each run gets a worktree `DATA_PATH/worktrees/<run-id>` on branch `agent/<run-id>`, from the current
   `HEAD`.
2. Output streams into the chat: text, a collapsed tool trace ("› 5 steps · read 3, edit 2, check").
3. When the run ends, the app commits the worktree, rebases it onto the current `HEAD` (other changes may
   have landed meanwhile), and evaluates review policy before executing any external check. The worktree index uses the main vault's schema. External checks run in a temporary copy of trusted main-vault code with candidate regular Markdown files overlaid; candidate scripts, symlinks and configuration never run.
4. **No changes** (a question): only the answer is shown.
5. **Applied automatically** when all of these hold: the rebase is clean, no new problems were introduced,
   no file was deleted or renamed, no `readonly` file was touched, all touched files are ordinary non-hidden `.md` files (not symlinks or executable files), and at most 5 files changed. The branch
   is fast-forwarded into the clone and the chat shows a change card: "Applied · 2 files +3 −1 · ✓ checks",
   with **View diff** and **Undo**.
6. **Needs review** otherwise: the same card with the reason ("deletes a file", "check found 1 new
   problem", "touches work/cv.md") and **Approve** / **Reject**. A follow-up message refines the same run.
   `AGENT_REVIEW=always` makes every change need review.
7. The worktree is removed once the change is applied or rejected.

### 4.5 Chat privacy boundary
Chat is a private workspace, independent of the dashboard's Show private toggle. Threads, messages,
attachments, tool traces, runs and diffs, including SSE updates, may contain any vault content. The chat
shows this policy explicitly. Do not open it while sharing a public dashboard screen. Its query cache
and transport do not depend on dashboard visibility. Agent commit subjects contain only `agent: update
vault`, never message text. Existing history is not rewritten. Dashboard read endpoints and history
retain their visibility filtering (§5.1); chat endpoints and chat events are explicitly exempt.

### 4.6 The chat surface
- **Threads**: a list of recent threads, a "new thread" action. Each thread keeps its provider session.
- **Messages** render markdown; `[[slug]]` becomes a chip that opens the item in the dashboard (§5.4).
- **Composer**: multi-line input, context chips (the current page is attached by default and removable),
  model chip, send / stop. A microphone button appears where the browser supports speech recognition;
  elsewhere the phone keyboard's dictation covers it.
- **Entry points from the dashboard** only pre-fill the composer, they never carry prompts of their own:
  "Ask about this" on an item, "Fix" on a problem, "Ask: …" as the last result of search.

---

## 5. Dashboard

### 5.1 Layout
- **Desktop**: left navigation (logo, private toggle, search `⌘K`, new task `C`), main view, and the
  chat as a persistent right pane (resizable, collapsible with `⌘J`, expandable to full width).
- **Phone (PWA)**: bottom tabs **Chat** (the landing tab) · **Today** · **Browse**. Search and the private
  toggle sit in the header. Item pages open full screen; "Ask about this" switches to Chat with the item
  attached.
- **Navigation** is built from the index: Home · Tasks · Graph · the dashboards · one entry per collection
  (schema `order`, with counts) · Notes · Settings. Pages that belong together are tabs of one entry: Tasks
  holds Today, Issues and, when the vault keeps a register, Delegations; Notes holds Documents; Settings holds
  Appearance, AI agents and Problems (badge with the count). "Show private" is off on every page load.
- **Private filtering happens on the server**: with the toggle off, private items, files and lines are not
  sent to the client at all. Links to them read "…"; an edit that still holds one puts the hidden link back
  where it was, or is refused with a request to turn on Show private when its place is no longer certain.
- Dark theme only in v1; colours are CSS variables so a light theme can be added later.

### 5.2 Today
The answer to "what is going on", built from dates in the vault, nothing invented:
- **Due and upcoming**: items whose `agenda` date fields fall within the next 14 days, grouped by day,
  plus overdue items of collections that have a `done` field. Done items drop out. Tasks can be ticked
  inline; a quick-add field creates a task.
- **Getting stale**: items whose date field is older than its `stale_after_days` (oldest first, at most 5),
  with an "Ask" shortcut ("draft a message to …").
- **Problems**: the count, linking to Problems.
- **Recent changes**: the last 10 commits, with their origin (app, agent, sync, external) and files, each
  with Undo where allowed.

### 5.3 Collection view
One component for every collection. A toolbar switches between the views the collection supports; the
first declared view (or Table) is the default, except that dated collections declaring a table first open as
a timeline. Search within the collection, filter by the fields whose values repeat (several values each, with
counts), sort, "+ New". A saved view chooses the items and suggests a layout, which can then be changed.
- **Cards / Timeline**: title, summary, first words of the page and state; a timeline, grouped by month, for
  collections with an agenda date or metrics.
- **Table**: one column per field (schema order, then inferred). Numeric columns draw an inline bar, so a
  collection of posts with metrics is its own performance chart. Dates show relative age.
- **Board**: columns are the values of an enum field (declared order, or the values present); dragging a
  card sets the field (§6). Offered for any enum, and for any text field with at most 8 distinct values.
- **Calendar**: month grid of the items by a date field. Dragging an item to another day sets that field.
  From Today, the calendar can show every collection with agenda dates at once, coloured by collection.

### 5.4 Item page
One page for every item, collection or note:
- **Header**: title, collection badge, `summary` fields, private lock, open in Graph, "Ask about this",
  "Copy as context" (this file plus the files it links to, private lines dropped, as one markdown block).
- **Properties**: the frontmatter as typed, editable fields (text, number, date picker, enum select,
  boolean toggle, link and list pickers). Read-only for `readonly` files and nested values.
- **Body**: rendered markdown, wikilinks as links (unresolved ones in red), private lines hidden when
  private mode is off. "Edit source" opens the whole file in a plain-text editor (desktop), saved as one
  commit with the hash check of §3.2.
- **Linked**: every item this one links to or is linked from, grouped by collection, each with its
  `summary` fields. This single generic section replaces every "met at", "appears in", "people met" or
  "posts about it" list.
- **History**: the file's recent commits with origin and Undo.

### 5.5 Graph
Graph of all non-private items, in 3D (pages on a brain, one region per collection) or as a flat
force-directed map; without WebGL 2 only the flat one. Node colour = collection, size = number of links. Filter
chips per collection and per tag; search flies to a node. Click: highlight neighbours and show a side card
(title, collection, summary fields, counts of links per collection, Open). Double-click opens the page.
Works with touch on the phone.

### 5.6 Search
`⌘K` palette over titles, slugs, frontmatter values and full text. Before anything is typed it lists the
places to go: the app's pages, the spaces and the collections. A query keeps the matching places on top,
then the items found, then "Add task: <query>". Enter opens the highlighted row, which is the top one until
the reader moves; "Add task" is offered only once the search has answered.

### 5.7 Problems
Generic checks, recomputed on every index change: unresolved links, duplicate slugs, frontmatter that does
not parse, missing required fields, enum values outside the declared list, values of the wrong type. When
the schema has a `check` command, the app runs it after changes (debounced) and lists its output lines,
linking any line that starts with a vault path. Each problem links to its file and has "Fix", which
pre-fills the chat.

### 5.8 Left to the chat on purpose
No forms for these; the chat does them better and the dashboard stays small: rename or delete items,
restructure files, write or rewrite long text, editorial or domain workflows (publishing a post,
scheduling in a hand-written table), bulk changes, exports for other tools, editing nested frontmatter.

### 5.9 Visual design
The reference design is the brain-app canvas (§11). Its look is kept; its domain-specific screens are not.
- Ground `#060708`, surfaces `#0F1114` / `#13161B`, borders `#1E2128` / `#2C3038`, text `#E6E8EB`,
  secondary `#A7ADB6`, muted `#8B919B`, accent lime `#B6F25C`, warning `#FBBF24`, error `#FB7185`.
- Collection palette, assigned in order unless the schema names one: teal `#2DD4BF`, blue `#60A5FA`,
  violet `#A78BFA`, pink `#F472B6`, amber `#FBBF24`, lime `#B6F25C`; notes are white.
- Inter for UI, JetBrains Mono for paths, slugs, counts and code; both bundled, never loaded from a CDN.
- Panels with 1px borders and 12px radius, controls 8px, 10px gaps; touch targets at least 44px on the
  phone.

---

## 6. Direct edits from the dashboard

The dashboard can do exactly four things. Each is one commit through the write path (§3.2), validated
against the schema first; an invalid write is refused with the reason.

| Operation | Used by | What it writes |
|---|---|---|
| `setField(path, key, value, baseHash)` | properties panel, board drag, calendar drag, task checkbox | replaces only the line(s) of that key |
| `createItem(collection, fields)` | "+ New", quick-add task | a new file from the template, slug from the title |
| `writeSource(path, content, baseHash)` | "Edit source" | the whole file as the user typed it |
| `undo(commit)` | change cards, Recent changes, History | `git revert` of that commit |

Writer rules:
1. **Frontmatter is edited line by line.** Parse to read; to write, replace only the changed key's lines,
   keeping key order, quoting and comments. A new key is appended before the closing `---`. Never
   re-serialise the block (libraries like gray-matter reformat it).
2. Values follow the vault's style: quote a value that contains `: ` or starts with `[`; lists of links as
   `  - "[[slug]]"`; empty list as `[]`.
3. New slugs: lowercase ASCII, hyphens; refused if the slug exists anywhere in the vault.
4. Commit message: `app: <operation> <path>`.

---

## 7. Hosting and access

- **Runs on** an always-on machine that also has the agent CLIs logged in (a small VPS or a home server
  container). One Docker image, docker compose, volumes for `VAULT_PATH` and `DATA_PATH`, restart always.
  The agent CLIs and their login state are mounted from the host or installed in the image; their
  credentials never enter the vault.
- **Access**: the app listens on localhost only. Tailscale Serve publishes it on the tailnet with HTTPS
  (`https://brain.<tailnet>.ts.net`); it is not on the public internet. When `ALLOWED_USER` is set, the app
  rejects any request whose `Tailscale-User-Login` header differs. No app accounts.
- **Phone**: installed as a PWA (manifest, icons, service worker for the shell only; data is always live).
- **Other machines** (laptop with Obsidian, terminal agents) sync through the git remote. For a near-live
  feel they should pull and push often (an Obsidian git plugin on a short interval, or agents pushing at the
  end of each session); the vault's `AGENTS.md` says so.
- **Security**: private repo, server disk, tailnet only. Claude file tools are scoped to worktrees, with no shell or hooks. Codex uses its workspace-write
  sandbox with network access disabled. External checks execute trusted main-vault code only. No telemetry, no analytics, no runtime CDNs. A deploy key that can write only to
  the vault repository.

### Configuration (environment)
| Variable | Default | Meaning |
|---|---|---|
| `VAULT_PATH` | required | the vault clone |
| `DATA_PATH` | `./data` | app.db and worktrees |
| `GIT_REMOTE` | none | remote to sync with; none = local-only |
| `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL` | git config | identity of every commit; the first name is the app's name until `.brain/theme.md` sets one |
| `ALLOWED_USER` | none | required Tailscale login |
| `AGENT_PROVIDERS` | `claude,codex` | providers in fallback order; empty disables the chat |
| `CLAUDE_MODEL`, `CLAUDE_DEEP_MODEL` | `sonnet`, `opus` | the default and deep composer choices; the newest model of every other family the CLIs report is listed too |
| `CODEX_MODEL` | Codex default | |
| `AGENT_REVIEW` | `guarded` | `guarded` (§4.4) or `always` |
| `TZ`, `PORT` | system, `3000` | |

---

## 8. Stack

Chosen for one long-lived process that holds the index, the watcher, the git queue and the agent runs.
- **Toolchain**: Vite+ for dev, build, test, lint and format across the workspace; pnpm workspaces.
- **Server**: Node.js (current LTS), TypeScript, Hono on `@hono/node-server` (REST + SSE + static files),
  Zod for request validation, chokidar, `yaml` (read only), the app's own frontmatter writer, MiniSearch for
  full text, `git` binary through a thin wrapper, better-sqlite3. Built with the Vite+ toolchain.
- **Client**: React 19 + TypeScript SPA on Vite, TanStack Router with file-based routing, TanStack Query
  (SSE events invalidate queries), Tailwind CSS v4 through its Vite plugin with CSS-first config (no
  `tailwind.config.js`), shadcn/ui, lucide icons, react-markdown + remark-gfm + a small wikilink plugin,
  CodeMirror 6 for "Edit source", `d3-force` for the flat graph and plain WebGL 2 for the 3D one. No chart library.
- **Quality**: oxlint with the anti-slop rule set (`github.com/dmmulroy/anti-slop`, adapted) and
  `github.com/shadcn-ui/lint`, both in the `lint` script; oxfmt for formatting. No ESLint, no Prettier.
  Vitest (parser, writer, git queue, agent runner first: that is where data can be lost), Playwright for a
  few end-to-end flows.
- **Repository**: `server/`, `web/`, `shared/` (types and API schemas), `examples/vault/` (a small
  synthetic vault used by tests and the demo; never real data), `Dockerfile`, `compose.yaml`.

---

## 9. Phases

Each phase is usable on its own.

| Phase | What | Done when |
|---|---|---|
| 0 | Vault contract in the user's vault: `AGENTS.md` + `CLAUDE.md`, `.brain/schema.json`, `tasks/` with a template, routing updated | `brain.py check` reads `.brain/schema.json`; an agent in the vault finds `AGENTS.md` |
| 1 | Index, watcher, SSE, read API; dashboard read-only: Today, collection views, item page, graph, search, Problems; private filtering | an edit made in any editor shows on the open page within 2 seconds, without reload |
| 2 | Git queue, commits, chat with Claude Code, worktrees, guarded auto-apply, Undo, Codex fallback | "add a person I met at <event>" lands as one commit, appears in its collection and the graph, and Undo reverts it |
| 3 | Docker, server, Tailscale Serve, header check, remote sync loop, PWA | chat from the phone produces a commit that the laptop pulls; a laptop push shows on the phone within 60 seconds |
| 4 | Direct edits (§6): properties, board and calendar drag, task checkbox and quick add, create, Edit source | every operation is one commit and leaves the rest of the file byte-identical (tests) |
| later | push notification when a run finishes, light theme, attachments in chat | |

---

## 10. Non-goals
- Multi-user, sharing, public pages, app accounts.
- Any knowledge stored outside the markdown files.
- Screens or code for a specific domain (LinkedIn analytics, CRM rules, editorial workflows): those are
  collections, views and chat.
- A prompt library, plugin system or settings screen inside the app.
- Maps, spreadsheet imports, automatic posting to external services.
- A native mobile app.

---

## 11. Design reference and what changes

Reference: the brain-app canvas, `private design reference`
(desktop D1–D19, phone M1–M19). It was drawn for v1 with real vault data; take its visual language and the
layouts below, not its domain screens. Never copy its data into the repository.

| Artboards | In v2 |
|---|---|
| D7, M19 Agent chat + diff | **The core.** Becomes the persistent right pane (desktop) and the Chat tab (phone). The diff card stays; Approve/Reject only for guarded changes, otherwise "Applied" + Undo |
| D1, M1 Overview | **Today** (§5.2): keep This week, Recent changes, the health card, and Reconnect as the generic "Getting stale". Drop Next post and LinkedIn at a glance |
| D2, M2 Graph | Keep, 2D and 3D, filters from collections and tags; drop project state and date range filters |
| D5, D9, D10, D12, M6, M7, M9, M11 item pages | **One item page** (§5.4), D5 Person as the layout model: header, properties, body, Linked, History. Drop per-type blocks (claim/story check, metrics form, previous/next edition) |
| D6, D11, D13, M8, M10, M12 lists | **Collection view, Table** (People and Events tables are the model) |
| D3, M3 Pipeline | **Collection view, Board**: one collection, one enum field. Drop the Scheduled/Published columns that mixed other files; keep the drag write preview as a toast |
| D4, M4 Calendar | **Collection view, Calendar** and Today's all-collections calendar |
| D8, M5 Performance | Dropped: a Table with numeric columns sorted by a metric covers it |
| D14, M13 Timeline | Dropped |
| D15, M14 Tasks | Tasks become a vault collection: Table + Today; drop app storage and JSON/checklist export |
| D16, M15 Profile | Dropped: core files are notes, shown by the item page |
| D17, M16 Health | **Problems** (§5.7), generic checks plus the vault's check command |
| D18, M17 Search | Keep, with generic actions and "Ask: …" |
| D19 Export | Reduced to "Copy as context" on the item page |
| M18 More | **Browse** tab: collections with counts, Notes, Graph, Problems, Show private |

---

## 12. Open decisions _(planned / not implemented)_
- Host: VPS (recommended: always on, agents already installed) or a home server container.
- Default chat model: Sonnet (recommended) or Opus.
- `AGENT_REVIEW`: `guarded` (recommended) or `always`.
