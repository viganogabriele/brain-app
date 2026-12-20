# AGENTS.md

This is an example second brain used by brain-app's tests and demo. Everything in it is invented.

1. Read `index.md` first: it says where things go.
2. The schema is `.brain/schema.json`. Keep frontmatter flat. New items start from the folder's template.
3. Link with `[[slug]]`, where slug is a filename without `.md`.
4. Run `python3 tools/check.py` after editing.
5. `notes/manifesto.md` is read-only.

## Documents and tasks

Store guides and reference Markdown under documents/<category>/<unique-slug>.md. Use pc for computer setup and inbox when unsure. Reuse an existing guide when possible. Use the configured authenticated Brain API with JSON requests.

- POST /api/ops/create-document with {"name":"Uptime Kuma.md","category":"pc","content":"# Uptime Kuma\n…"} and keep the returned path. If only the vault is available, write the file there and report any pending task action.
- Look up lists with GET /api/task-lists and existing tasks with GET /api/tasks. POST /api/tasks with title, optional listId, and attachments containing the returned vault-relative path including .md.
- To attach to an existing task, POST /api/tasks/<id> with its current version and the complete deduplicated attachments array. On conflict, reread before retrying. Verify via GET /api/tasks. Completing or unlinking a task keeps the file.
- Project frontmatter uses brain_documents, a list of quoted wikilinks such as `"[[documents/pc/uptime-kuma.md]]"`.
