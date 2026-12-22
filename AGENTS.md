# Working on brain-app

This repository is **public**. The app shows its owner's second brain: real people, work and private notes.

## Never let private data into the repository

This rule has no exceptions, and it applies to every agent and contributor.

- **No screenshot, recording, trace or export made with a real vault may be committed**, not even
  temporarily, cropped, blurred or on a branch: the history is public and permanent.
- The same goes for text taken from a real vault: names, emails, note titles, paths and quotes. Keep them
  out of code, tests, fixtures, docs, commit messages and branch names.
- Never put them in pull requests, issues, comments or any external service either.
- When you check the app against a real vault, work on a copy **outside the repository**, and write
  screenshots and logs to a temporary directory **outside the repository** too. Delete them when done.
- Images that belong in the repository (`docs/images/`, `e2e/__screenshots__/`) are made only with the
  example vault in `examples/vault`.
- Before each commit, read `git status` and `git diff --cached --stat`, and open every added or changed
  image. If you cannot tell which vault an image shows, do not commit it.
- If private data has been committed, stop and tell the owner at once. Do not push. Deleting the file in a
  later commit does not remove it from the history.

## Conventions

- `docs/design.md` has the interface rules, `docs/cockpit.md` the spaces and widgets.
- No vault-specific words or branches in the sources (`server/test/vocabulary.test.ts` checks this).
- `pnpm check` runs formatting, lint and types; `pnpm test` runs the unit tests.
