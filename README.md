# brain-app

A self-hosted, chat-first interface to a second brain kept as markdown files in a git repository.

- **Chat** with the coding agents you already pay for (Claude Code, with Codex as fallback). They edit the
  markdown in a git worktree; small, safe changes land on their own as one commit you can undo, the rest
  wait for your approval.
- **Dashboard**: the same files as live views. Today (what is due, what is getting stale, recent changes),
  one table / board / calendar per folder, an item page with properties, links in both directions and
  history, a graph, `⌘K` search and a list of problems. An edit made anywhere (an editor, a laptop push, an
  agent) shows on every open page within seconds.
- **The files stay the source of truth for your vault.** Notes, profiles and collection items remain Markdown files. Tasks are stored inside Brain-app’s SQLite database (`DATA_PATH/app.db`), alongside chat history. Back up this database to preserve tasks. Every vault change is a git commit with your identity and an origin prefix (`app:`, `agent:`,
  `external:`), and no AI attribution.
- **Your cockpit, in Markdown.** The home page, any number of extra "spaces" and the whole look (accent,
  ambient background, fonts, density, motion) live in `.brain/dashboards/*.md` and `.brain/theme.md`. Edit
  them in the app (drag, resize, settings, a live theme studio), in any editor, or by asking the agent; every
  change is a commit. See [`docs/cockpit.md`](docs/cockpit.md).
- **Generic.** It knows nothing about your vault. Collections, field types, titles and links are inferred
  from the files; one optional JSON file refines them.

Single user, meant to run on a machine you own and reach over your private network (Tailscale). See
[`SPEC.md`](SPEC.md) for the full specification.

## Try it on the example vault

Requirements: Node.js ≥ 22.18, pnpm, git, python3 (the example vault's check script).

```sh
pnpm install
pnpm demo
```

`pnpm demo` copies [`examples/vault/`](examples/vault) (a small, invented vault) to `data/demo/vault`,
makes it a git repository, and starts the server and the web app. Open <http://localhost:5173>.
Each demo start resets its vault, chat history and agent worktrees in `data/demo`.
To use the chat, log in to `claude` and/or `codex` on the same machine first.

## Tasks

Create tasks from Tasks or Today. Titles, notes, due dates, priorities and completion live in
`DATA_PATH/app.db`; creating or editing a task never creates a Markdown file or a vault commit.
Existing visible Markdown task collections are copied into the database once on startup. The original
files remain untouched, and later imports preserve edits made in Brain-app. Keep `app.db` (and its WAL
when the app is running) in your backups, or use SQLite’s backup API for a consistent live backup.

## Your vault: the contract in short

Any folder of markdown files in a git repository works. What the app reads:

- **Items**: every `.md` file. Ignored: dot-folders, `node_modules`, files starting with `_`, files named
  `template.md`, non-markdown files.
- **Slug** = file name without `.md`, unique across the vault. **Title** = frontmatter `title`, else `name`,
  else the first `# ` heading, else the slug.
- **Frontmatter**: optional flat YAML (strings, numbers, booleans, dates as `YYYY`, `YYYY-MM` or
  `YYYY-MM-DD`, lists). Nested values are shown but never edited.
- **Collections**: a folder whose files mostly have frontmatter, or that has a `_template.md` /
  `template.md`. New items are created from the template.
- **Links**: `[[slug]]`, `[[slug|alias]]`, `[[slug#heading]]`, `[[path/to/file]]`, in frontmatter or body.
- **Private**: `private: true` in frontmatter, files matched by the schema's `private` globs, and any line
  containing `[private]`. Hidden unless "Show private" is on; filtered on the server.
- **`.brain/schema.json`** (optional): labels, icons, colours, title and summary fields, field types,
  enums, required fields, staleness, views (table, board, calendar), navigation order, `ignore` /
  `private` / `readonly` globs and a `check` command whose output appears in Problems. Example in
  [`examples/vault/.brain/schema.json`](examples/vault/.brain/schema.json); every key in SPEC §2.3.
- **`.brain/theme.md`, `.brain/dashboards/*.md`** (optional): the look and the dashboards, generated from
  the vault until you change them ([`docs/cockpit.md`](docs/cockpit.md)).
- **`AGENTS.md`** at the root (and a `CLAUDE.md` saying "Read AGENTS.md") tells agents how your vault is
  organised. The app adds only a few generic rules.

## Configuration

Environment variables (SPEC §7):

| Variable                              | Default         | Meaning                                                       |
| ------------------------------------- | --------------- | ------------------------------------------------------------- |
| `VAULT_PATH`                          | required        | the vault's git clone                                         |
| `DATA_PATH`                           | `./data`        | `app.db` (chat threads, runs) and agent worktrees             |
| `GIT_REMOTE`                          | none            | remote to pull from and push to; none = local only            |
| `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL` | git config      | identity of every commit                                      |
| `ALLOWED_USER`                        | none            | required `Tailscale-User-Login`; other requests get 401       |
| `AGENT_PROVIDERS`                     | `claude,codex`  | providers in fallback order; empty disables the chat          |
| `CLAUDE_MODEL`, `CLAUDE_DEEP_MODEL`   | `sonnet`,`opus` | the default and deep Claude choices of the composer           |
| `CODEX_MODEL`                         | Codex's default | model for Codex runs                                          |
| `AGENT_REVIEW`                        | `guarded`       | `guarded` (small safe changes apply on their own) or `always` |
| `TZ`, `PORT`                          | system, `3000`  | timezone for Today; HTTP port                                 |
| `HOST`                                | `127.0.0.1`     | listen address                                                |

## Running it for real

[`docs/deploy.md`](docs/deploy.md): Docker image, `compose.yaml`, deploy key, agent CLI logins, Tailscale
Serve and installing the PWA on a phone.

## Development

Create a `.env` with two lines, `VAULT_PATH=/absolute/path/to/your/vault` and
`DATA_PATH=/absolute/path/for/app/data`. `pnpm dev` loads this file for both the backend and frontend;
variables already set in your shell take precedence. Absolute paths are needed because workspace
scripts run from `server/` and `web/`. The local `.env` is ignored by Git. (`.env.example` is the
deployment configuration for Docker; see [`docs/deploy.md`](docs/deploy.md).)

```sh
pnpm dev          # server (node --watch) and web (Vite) against VAULT_PATH
pnpm check        # format, lint (oxlint, anti-slop, shadcn lint) and typecheck
pnpm test         # Vitest, all packages
pnpm e2e          # Playwright, against a fresh copy of the example vault
```

Layout: `server/` (Hono, the index, the git queue, the writer, agent runs), `web/` (React, TanStack Router
and Query, Tailwind v4, shadcn/ui), `shared/` (types and API schemas), `examples/vault/` (synthetic test
vault). How it was built: [`briefs/`](briefs) and [`docs/progress.md`](docs/progress.md).

Task lists (for example Home, Work, or Instagram) live alongside tasks in `DATA_PATH/app.db`.
Deleting a list moves its tasks to Inbox. Renaming or deleting a conversation changes only app data;
conversations with running work or changes awaiting review must be resolved first.

The chat model picker lists the newest model of every family the installed CLIs know about, and
follows them as they update: Claude families (Mythos, Fable, Opus, Sonnet, Haiku…) from Claude Code's
`~/.claude.json` (or `$CLAUDE_CONFIG_DIR/.claude.json`), OpenAI families (Sol, Astra, Terra, Luna…) from
Codex's `models_cache.json`. Older versions are not listed. `CLAUDE_MODEL` and `CLAUDE_DEEP_MODEL` name the
families used by default; any other Claude choice falls back to `CLAUDE_MODEL` if it is unavailable.
OpenAI choices run through the installed Codex CLI and its existing sign-in. No separate API key is
required for that path. Without the CLIs' caches, the configured models remain selectable.

Project pages detect GitHub repositories from explicit repository fields or one unambiguous GitHub
reference in the Markdown. A project can also save a repository URL into its file. Open PRs and issues
are read from GitHub, with a short cache, and link back to their source. Public repositories work
without credentials; private repositories use `GH_TOKEN` / `GITHUB_TOKEN` or an existing `gh auth login`.
Repository search opens GitHub; it never associates a result automatically.
