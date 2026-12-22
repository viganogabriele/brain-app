<div align="center">

# brain

**A self-hosted dashboard for a second brain kept as Markdown files in a git repository.**

Your notes stay plain files you can open in any editor. brain reads them and turns them into live tables,
boards, calendars, a graph and a home page you can arrange as you like. Every change it makes is a git commit.

[Try the demo](#try-it-in-a-minute) · [Bring your own vault](#your-vault) ·
[Build a vault](docs/build-a-vault.md) · [Deploy](docs/deploy.md) · [Specification](SPEC.md)

<img src="docs/images/home.png" alt="The brain home page: a greeting, open tasks, an agenda and progress rings for the day, week, month and year" width="900">

</div>

## Why

- **Your files are the source of truth.** Notes, people, books, recipes: they all stay `.md` files in your
  own git repository. Delete the app and you lose nothing.
- **It knows nothing about your vault.** Collections, field types, titles and links come from the folders
  and frontmatter it finds. A new folder or a new field shows up without a code change.
- **Every change is a commit**, made with your git identity and an origin prefix (`app:`, `agent:`,
  `external:`). You can see and undo any edit, and there is never any AI attribution.
- **Live everywhere.** An edit made in the app, in your editor, by an agent or pushed from a laptop
  reaches every open page within seconds.
- **Yours to host.** Single user, on a machine you own, reached over Tailscale or behind your own
  OpenID Connect sign-in.

## What you get

|                             |                                                                                                                                                                                                                                                                                                                            |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Home and spaces**         | A home page and any number of extra spaces built from widgets (tasks, agenda, collections, charts, countdowns, a focus timer, quick capture). Drag, resize and configure them in the app; they are stored as Markdown in `.brain/dashboards/`.                                                                             |
| **Today**                   | What is due, what is coming up and what is getting stale.                                                                                                                                                                                                                                                                  |
| **Collections**             | Every folder of similar files becomes a table, a board or a calendar, with filters, sorting and saved views.                                                                                                                                                                                                               |
| **Item pages**              | Properties you can edit in place, the rendered note, links in both directions and the file's git history.                                                                                                                                                                                                                  |
| **Tasks**                   | Quick capture with natural dates (`tomorrow !high #home`, "venerdì prossimo"), lists and priorities.                                                                                                                                                                                                                       |
| **Graph, search, problems** | A graph of every link, `⌘K` search across the vault, and a list of broken links, duplicate slugs, missing required fields and your own `check` script's output.                                                                                                                                                            |
| **Theme studio**            | Accent, ambient background, fonts, density, radius and motion, saved to `.brain/theme.md`.                                                                                                                                                                                                                                 |
| **Privacy**                 | `private: true`, private globs or a `[private]` tag hide content until you turn on "Show private". The server does the filtering. Note: "Show private" (`?private=1`) is a UI visibility toggle for screen-sharing and everyday browsing, not an access-control boundary—any authenticated session can view private items. |
| **GitHub projects**         | Project pages show the open PRs and issues of the repository they mention.                                                                                                                                                                                                                                                 |
| **Internal issues**         | Private per-project ideas, proposals, improvements, features and bugs stored as Markdown in `.brain/issues/` inside the vault (accessible to AI agents), with a global filtered view, clear separation between ideas to evaluate and actionable work, and conversion into tasks.                                           |
| **MCP server**              | Authenticated Streamable HTTP MCP endpoint (`/mcp`) with revocable per-client bearer tokens and per-token privacy scoping so coding agents (Claude Code, Codex, T3 Code) can manage tasks, study tracking, vault documents, search, and internal issues remotely.                                                          |
| **Phone ready**             | Installable as a PWA, built for small screens first.                                                                                                                                                                                                                                                                       |

<div align="center">
<img src="docs/images/item.png" alt="An item page for a contact: notes with wiki links, editable properties and linked items" width="900">
</div>

## A real brain, in practice

brain was built for, and is used every day on, one person's vault. Its contents stay private, but
its shape is a good tour of what the app can do. Some names below are generalised.

```
second-brain/
├── AGENTS.md              rules for every AI agent that touches the vault
├── index.md               a routing table: "for this task, open these files"
├── conventions.md         how each folder is written
├── prompts.md             reusable sessions: braindump, write a post, interview, integrity check
├── people/                ~60 contacts         → table by last contact, board by closeness
├── events/                hackathons, talks…   → table and calendar
├── writing/
│   ├── ideas/             post ideas           → board: raw → draft → ready
│   └── posts/             published posts      → claim, story and metrics for each
├── work/
│   ├── projects/          ~30 projects         → board: active · paused · done · abandoned
│   └── association/
│       └── partners/      a small CRM          → private, with follow-up dates
├── tools/brain.py         a stdlib-only checker, wired into Problems
└── .brain/
    ├── schema.json        about 260 lines that turn all of the above into views
    └── dashboards/home.md
```

Nothing in the app knows what a "contact" or a "post idea" is. Every screen above comes from the
folders plus a few lines of schema.

### A personal CRM, without a CRM

People get a `closeness` scale and a `last_contact` date. Anyone not heard from in 90 days surfaces on
the home page under **Getting stale**. Partner organisations get a status pipeline, 60-day reminders,
and a whole folder marked private.

```json
"people": {
  "title": "name",
  "summary": ["role", "org"],
  "fields": {
    "closeness": { "type": "enum", "values": ["never-met", "acquaintance", "know", "friendly", "close"] },
    "last_contact": { "type": "date", "stale_after_days": 90 },
    "want_to_meet": { "type": "boolean" }
  },
  "views": [
    { "type": "table", "sort": "-last_contact" },
    { "type": "board", "group_by": "closeness" }
  ]
}
```

### A writing pipeline

A thought captured on the phone lands in `ideas/` as `raw`. It moves to `draft`, then `ready`, by
dragging a card on the board. Once published, it becomes a file in `posts/` that records its claim, its
story and its numbers. A `target` date puts it on the agenda.

### A home page that keeps you honest

```md
## Pulse

stat × 4 (projects, ideas, events, people), each with a 12-month sparkline
breakdown: ideas by status · projects by state
collection: raw ideas, as cards

## Memory

stale the contacts and partners drifting away
resurface three random notes a day, to stumble on old thinking
graph every link, arcing over a brain coloured by collection
activity six months of vault changes as a heatmap
```

### Agents as first-class editors

The vault is written to be handed to an AI. `AGENTS.md` tells Claude Code, Codex or any other agent
where to look (`index.md`), how to write (`conventions.md`), to run `tools/brain.py check` after every
edit, and which files are read-only. Agents and people use the same write path, so about half of
the vault's commits start with `agent:` and show up live in the app, with Undo, like any other edit.

Want to build a vault like this from scratch? [`docs/build-a-vault.md`](docs/build-a-vault.md) walks
through the architecture and provides ready-to-use AI prompts to scaffold the repository, run the
100-question voice and facts interviews, and set up category workflows.

## Try it in a minute

You need Node.js ≥ 22.18, pnpm, git and python3 (the example vault's check script uses it).

```sh
pnpm install
pnpm demo
```

Open <http://localhost:5173>. `pnpm demo` copies [`examples/vault/`](examples/vault), a small invented
vault, to `data/demo/vault`, makes it a git repository and starts the server and the web app. The demo
resets every time it starts.

## Your vault

Any folder of Markdown files in a git repository works as it is. The rules in short:

- **Items.** Every `.md` file is an item. Dot-folders, `node_modules`, files starting with `_` and
  `template.md` files are ignored.
- **Slug and title.** The slug is the file name without `.md` and is unique across the vault. The title is
  frontmatter `title`, else `name`, else the first `# ` heading, else the slug.
- **Frontmatter.** Optional flat YAML: strings, numbers, booleans, dates (`YYYY`, `YYYY-MM`,
  `YYYY-MM-DD`) and lists. Nested values are shown but never edited.
- **Collections.** A folder whose files mostly have frontmatter, or that has a `_template.md`. New items
  are created from the template.
- **Links.** `[[slug]]`, `[[slug|alias]]`, `[[slug#heading]]` and `[[path/to/file]]`, in frontmatter or
  in the body.

Edits from the dashboard are surgical: changing a field rewrites that line and leaves the rest of the
file byte for byte as it was.

### Optional configuration, inside the vault

```
.brain/
  schema.json        labels, icons, colours, field types, enums, required fields,
                     staleness, views, navigation order, ignore/private/readonly globs,
                     collection `issues: true` opt-in, and a check command whose output appears in Problems
  theme.md           the look (generated until you change it)
  dashboards/
    home.md          the home page
    kitchen.md       any other space, shown in the sidebar
  issues/
    <project-slug>/
      <issue>.md     internal project issues (YAML frontmatter + Markdown description),
                     readable and editable directly by AI agents working on the vault
```

A dashboard is ordinary Markdown with widget blocks:

````md
---
title: Kitchen
icon: chef-hat
order: 20
---

```widget
type: collection
collection: recipes
display: cards
size: l
```
````

- [`examples/vault/.brain/`](examples/vault/.brain): a complete example.
- [`docs/build-a-vault.md`](docs/build-a-vault.md): architecture guide and AI interview prompts to build a vault from scratch.
- [`docs/cockpit.md`](docs/cockpit.md): every theme option and widget.
- [`docs/delegations.md`](docs/delegations.md): read-only delegations register format, optional `Assigned by` extension and cross-team workload view.
- [`docs/network-views.md`](docs/network-views.md): saved views, contact reminders and aliases.
- [`docs/mcp.md`](docs/mcp.md): connecting remote coding agents over Streamable HTTP MCP (`/mcp`) with revocable bearer tokens.
- [`SPEC.md`](SPEC.md) §2: the full vault contract.

## Where data lives

| What                                                   | Where                       | Back it up by                                                           |
| ------------------------------------------------------ | --------------------------- | ----------------------------------------------------------------------- |
| Notes, collections, dashboards, theme, internal issues | the vault, as Markdown      | it is a git repository; set `GIT_REMOTE` to push                        |
| Tasks, lists, study, preferences, sessions, MCP tokens | `DATA_PATH/app.db` (SQLite) | copying `app.db` and `app.db-wal`, or SQLite's backup API while running |

Task collections already in the vault are imported into the database once at startup. The original files
are left untouched, and creating or editing a task never writes to the vault.

## Run it for real

[`docs/deploy.md`](docs/deploy.md) walks through a Docker deployment, step by step, with one of two ways
in:

- **Public internet**, behind Caddy with automatic HTTPS and sign-in through your OpenID Connect provider
  (`AUTH_MODE=oidc`, tested with Pocket ID).
- **Tailscale only**, with no public port: Tailscale Serve adds the user's login and the app checks it
  (`AUTH_MODE=tailscale`).

Every variable is documented in [`.env.example`](.env.example) and validated at startup; a wrong value
stops the app with a message naming it. The guide also covers backups, updates and rollbacks, and
installing the PWA on a phone.

## Development

Create a `.env` in the repository root with absolute paths:

```sh
VAULT_PATH=/absolute/path/to/your/vault
DATA_PATH=/absolute/path/for/app/data
```

Then:

```sh
pnpm dev          # server (node --watch) and web app (Vite) against VAULT_PATH
pnpm check        # format, lint (oxlint, anti-slop, shadcn lint) and typecheck
pnpm test         # Vitest, all packages
pnpm e2e          # Playwright, against a fresh copy of the example vault
```

Variables set in your shell win over `.env`. Without `AUTH_MODE` the server listens only on
`127.0.0.1` with no sign-in.

| Variable                              | Default             | Meaning                                                                                              |
| ------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------- |
| `VAULT_PATH`                          | required            | the vault's git clone                                                                                |
| `DATA_PATH`                           | `./data`            | where `app.db` lives                                                                                 |
| `GIT_REMOTE`                          | none                | remote to pull from and push to; none means local only                                               |
| `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL` | git config          | identity of every commit; first name = app name until theme.md sets one                              |
| `AUTH_MODE`                           | `none`              | `oidc`, `tailscale` or `none` (loopback only)                                                        |
| `PORT`, `HOST`                        | `3000`, `127.0.0.1` | where the server listens                                                                             |
| `TZ`                                  | system              | timezone for Today and the agenda                                                                    |
| `BRAIN_CHECK_COMMAND`                 | none                | check command, run in the vault's folder; keep its script outside the vault                          |
| `ALLOW_VAULT_CHECK`                   | `false`             | opt-in to run `.brain/schema.json`'s `check` command (grants server code execution to vault pushers) |
| `GH_TOKEN`                            | none                | read-only token for private repositories on project pages                                            |

### Layout

```
server/     Hono API: the index, the file watcher, the git queue, the writer, auth
web/        React, TanStack Router and Query, Tailwind v4, shadcn/ui
shared/     types and API schemas shared by both
examples/   the synthetic vault used by the demo and the tests
e2e/        Playwright tests, accessibility checks and visual baselines
deploy/     Caddyfile and the Tailscale compose override
```

More background: [`SPEC.md`](SPEC.md) (what the app is and why) and [`docs/design.md`](docs/design.md)
(visual rules).

### Sharing a task

Any task can be sent to someone without an account. Open its menu (or the share button on its row), choose **Share with a friend** and copy the link; on a phone, **Send link** opens the system share sheet. **Create and share** does it in one step for a new task. The guest sees the title, the due date and, only if you turn on **Include my notes**, the notes; they can set the status and leave a message, which appear on the task at once. The name you give the guest, the list and the linked pages stay with you.

A task can also be linked to pages and documents, shared or not. A page lists its tasks, and a task added there is linked to it.

Anyone holding the link can read and update that one task for 30 days from the last time you copied it. The name does not verify identity. **Stop sharing** makes the link useless at once and keeps the task. The link secret is stored in the server's `app.db`, so the same link can be copied again: protect that file and its backups like the vault. Shared tasks made by older versions become ordinary tasks linked to their project, and their links keep working until they expire.

Guests need network access to the Brain origin over HTTPS. The guest page, script and task endpoint (`/share`, `/share/app.js`, `/share/task`) run before owner sign-in. Keep the owner routes protected. A localhost or tailnet-only address remains unreachable outside that network. Never expose an unauthenticated Brain server to share a task.

### Pull requests

With **Show private** on, the **Issues** tab lists the open pull requests authored by the GitHub account authenticated on the server (`GH_TOKEN`, `GITHUB_TOKEN` or `gh auth login`), and the `pulls` widget puts them on any dashboard. The feed searches across accessible repositories, refreshes every two minutes and flags partial results at GitHub's 1,000-result search limit.
