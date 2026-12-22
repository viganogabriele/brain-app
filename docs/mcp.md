# MCP Server

`brain-app` exposes an authenticated, stateless **Streamable HTTP** [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) endpoint at `/mcp`.

It lets remote coding agents (T3 Code, Claude Code, Codex, and other Streamable HTTP MCP clients) manage Brain tasks, task lists, vault documents, vault search, internal issues, and study tracking across devices without direct SQLite access or custom wrapper scripts.

## Security & Privacy Model

- **Per-client bearer tokens**: Every request to `/mcp` must present `Authorization: Bearer brain_mcp_...`. Interactive browser cookies (`__Host-brain-session`) are never accepted on `/mcp`, and MCP tokens can never call `/api/*` owner routes (including token management, update requests, or shared-task links).
- **Hashed storage & instant revocation**: Tokens are created with 256 bits of CSPRNG entropy, shown once in the UI, and stored in `DATA_PATH/app.db` (`mcp_tokens`) as SHA-256 digests. Revoking a token immediately invalidates it.
- **Explicit privacy scoping**: Each token has an `allowPrivate` flag (off by default).
  - When **off** (`Public only`): private vault files, `[private]` lines, private internal issues, tasks made from an issue that is private or partly hidden, and private task attachments are hidden from the agent. The agent cannot attach or overwrite private paths.
    - Hidden links are shown as `…`, and so are links to pages that do not exist, so the agent cannot find out which private names exist.
    - A file or issue with a hidden part (including such a link) has a `null` `hash`. Its text cannot be replaced, and an issue or task with hidden text cannot be edited. `attach_document_to_item` still works: pass `null` as `baseHash`.
    - Collections with no visible items are not listed.
    - New documents and issues always get a random suffix in their file name (`backup-plan-3f9a1c.md`), whether or not the name is taken, so use the path in the result.
    - `create_document` only accepts a category that `list_documents` returns. A private category, a read-only one and one that does not exist are refused with the same message. To start a new category, create its first document in the app or with a token that has private access.
  - When **on** (`Private allowed`): the agent sees and edits private items subject to the normal read-only and schema rules.
- **Read-only tokens**: A token created with **Read only** is offered only the tools marked read-only below. Every other tool is refused.
- **Origin, host, and rate limits**: `/mcp` enforces the server's `Host` allowlist, rejects cross-origin browser requests (any mismatched `Origin` or `Sec-Fetch-Site`), returns `Cache-Control: no-store`, caps request size at 2 MiB, and rate-limits both failed authentication attempts (per IP) and MCP requests (per token).
- **Git conventions**: Every vault write goes through the existing server `ops` and `issues` services—respecting optimistic locking (`baseHash`), read-only paths, and schema validation—and commits with the `agent:` prefix using your configured `GIT_AUTHOR_NAME` / `GIT_AUTHOR_EMAIL` with no AI attribution. Commits appear live in Brain and can be undone with one click.

## Creating an access key

1. Sign in to the app.
2. Open **Settings → AI agents** from the bottom of the left sidebar (or from **Browse** on mobile). The page calls a token an _access key_.
3. Enter a descriptive client name (e.g. `Claude Code — laptop`), choose an optional expiration, and leave **Allow private items** off unless that client needs private vault content. Turn on **Read only** if it only needs to look things up.
4. Click **Create key** and copy the `brain_mcp_...` secret immediately—it is not shown again.

## Connecting Clients

Replace `https://brain.example.com/mcp` with your instance URL and `<your-token>` with your access key.

### Claude Code

Export your token (without logging it to shell history) or store it in your environment as `BRAIN_MCP_TOKEN`, then run:

```sh
claude mcp add --transport http brain https://brain.example.com/mcp \
  --header "Authorization: Bearer ${BRAIN_MCP_TOKEN}"
```

### Codex CLI

Export your token in your shell (e.g. `export BRAIN_MCP_TOKEN="brain_mcp_..."`) and add this to `~/.codex/config.toml`:

```toml
[mcp_servers.brain]
url = "https://brain.example.com/mcp"
bearer_token_env_var = "BRAIN_MCP_TOKEN"
```

### T3 Code & Generic Streamable HTTP Clients

```json
{
  "mcpServers": {
    "brain": {
      "type": "http",
      "url": "https://brain.example.com/mcp",
      "headers": {
        "Authorization": "Bearer <your-token>"
      }
    }
  }
}
```

## Git or MCP?

An agent with a clone of the vault does not need MCP for what lives in the vault. The rest is in the app's database, which only the app can reach.

| What                                                             | Where it lives       | How an agent changes it                                    |
| ---------------------------------------------------------------- | -------------------- | ---------------------------------------------------------- |
| Notes, collections, documents, dashboards, theme, schema, issues | the vault (Markdown) | edit the files and commit; MCP covers documents and issues |
| Tasks and task lists                                             | `app.db`             | MCP only                                                   |
| Study subjects, sessions and goals                               | `app.db`             | MCP only                                                   |
| Study timer                                                      | `app.db`             | in the app; MCP can read it                                |
| Shared-task links, access keys, app updates                      | `app.db`, the server | in the app only, on purpose                                |

Study data has no private flag: like task titles and notes, every access key can read it, and every key that is not read-only can change it. For a key without private access, links to hidden pages and `[private]` lines in subject names and session notes are removed, as in tasks.

## Available Tools

The toolset stays intentionally small and focused on what agents cannot safely do through Git alone:

| Tool                      | Purpose                                                                                                 | Locking / Safety                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `list_task_lists`         | List SQLite task lists (`id`, `name`)                                                                   | Read-only                                       |
| `manage_task_list`        | Create, rename, or delete a task list                                                                   | Publishes live SSE update                       |
| `list_tasks`              | List tasks with optional filters (`listId`, `done`, `priority`, `attachment`, `query`)                  | Read-only, privacy-filtered                     |
| `create_task`             | Create a task with optional notes, due date, priority, `listId`, and `attachments`                      | Rejects private paths on public tokens          |
| `update_task`             | Update fields, complete/reopen, or manage `attachments` / `addAttachments` / `removeAttachments`        | Optimistic lock via `version`                   |
| `delete_task`             | Delete a task (attached vault files are kept)                                                           | Optimistic lock via `version`                   |
| `list_documents`          | List Markdown documents under `documents/<category>/<slug>.md`                                          | Read-only, privacy-filtered                     |
| `read_vault_item`         | Read any visible document, note, or collection item (returns `hash` for locking)                        | Read-only, privacy-filtered                     |
| `create_document`         | Create `documents/<category>/<slug>.md` and commit with `agent:`                                        | Slug, schema, read-only & privacy checks        |
| `update_document`         | Replace source of an existing document under `documents/`                                               | Optimistic lock via `baseHash`                  |
| `attach_document_to_item` | Attach or detach a document in a vault item's `brain_documents` frontmatter field                       | Optimistic lock via `baseHash`, `agent:` commit |
| `search_vault`            | Full-text search, list items in a collection, or list collections                                       | Read-only, privacy-filtered                     |
| `list_issues`             | List internal issues in `.brain/issues/`                                                                | Read-only, privacy-filtered                     |
| `create_issue`            | Create an internal issue linked to a vault item                                                         | `agent:` commit                                 |
| `update_issue`            | Update status, details, or archive state of an internal issue                                           | Optimistic lock via `baseHash`, `agent:` commit |
| `get_study`               | Read subjects, goals, the timer, and sessions filtered by `from`, `to`, `subjectId`, with total minutes | Read-only                                       |
| `manage_study_subject`    | Create, update, archive, or delete a study subject                                                      | Changes only the fields passed; live SSE update |
| `manage_study_session`    | Record, update, or delete time spent studying                                                           | Changes only the fields passed; live SSE update |
| `set_study_goals`         | Set the overall daily and weekly goals                                                                  | Changes only the goals passed; live SSE update  |
