# AGENTS.md

This is an example second brain used by brain-app's tests and demo. Everything in it is invented.

1. Read `index.md` first: it says where things go.
2. The schema is `.brain/schema.json`. Keep frontmatter flat. New items start from the folder's template.
3. Link with `[[slug]]`, where slug is a filename without `.md`.
4. Run `python3 tools/check.py` after editing.
5. `notes/manifesto.md` is read-only.

## Documents and tasks

Store guides and reference Markdown under `documents/<category>/<unique-slug>.md`. Use `pc` for computer setup and `inbox` when unsure. Reuse an existing guide when possible.

When the Brain MCP server is connected, prefer its MCP tools over ad-hoc HTTP calls:

- Search or check existing guides first with `list_documents` and `read_vault_item`.
- Create new guides with `create_document` (`name`, `category`, `content`) or edit an existing one with `update_document` using its `hash` as `baseHash`. Vault writes commit with the `agent:` prefix and respect read-only and privacy rules.
- Manage SQLite task lists and tasks with `list_task_lists`, `list_tasks`, `create_task`, and `update_task`. Always pass the task's current `version` on updates, and prefer `addAttachments` / `removeAttachments` when linking documents. On conflict, reread before retrying. Completing or unlinking a task keeps the Markdown file.
- Attach a document to a project or vault item using `attach_document_to_item` (`itemPath`, `documentPath`, `baseHash`), which updates the `brain_documents` frontmatter list (`"[[documents/pc/uptime-kuma.md]]"`).
- Track internal project ideas, bugs, and improvements with `list_issues`, `create_issue`, and `update_issue`.
- If only the local vault filesystem is available (no Brain MCP connection), write documents under `documents/<category>/<unique-slug>.md` and report any pending SQLite task action.
