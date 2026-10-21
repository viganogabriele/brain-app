# Deploying brain-app

One Docker image on an always-on machine, published on your tailnet with Tailscale Serve. The app listens
on `127.0.0.1` only; it is never on the public internet.

## Prerequisites

- A Linux machine that stays on, with Docker (with the compose plugin), git and Tailscale installed, joined
  to your tailnet. HTTPS must be enabled for the tailnet (Tailscale admin console, DNS page).
- A private git repository holding the vault.
- A Claude and/or ChatGPT subscription for the agent CLIs (`claude`, `codex`). The CLIs are inside the image;
  only their login state comes from the host.

## 1. Deploy key and vault clone

Create a key that can write to the vault repository and nothing else:

```sh
ssh-keygen -t ed25519 -N '' -C brain-app-deploy -f ~/brain/deploy_key
chmod 600 ~/brain/deploy_key
```

In the vault repository's settings add `~/brain/deploy_key.pub` as a deploy key with write access. Never
reuse a personal key. Then clone the vault with it:

```sh
GIT_SSH_COMMAND='ssh -i ~/brain/deploy_key -o IdentitiesOnly=yes' \
  git clone git@<host>:<owner>/<vault-repo>.git ~/brain/vault
```

## 2. Initialize dedicated container credentials and SSH trust

The application no longer mounts your host's `~/.claude` or `~/.codex`. Create `.env` as described in
step 3 before running the commands below.

Create `known_hosts` containing your remote's public SSH host key and verify its fingerprint through a
trusted independent channel before running Compose, including the login commands below. For example,
compare with your Git hosting provider's published fingerprints. The file must already exist so Docker
does not create a directory in its place. It is mounted read-only and SSH uses `StrictHostKeyChecking=yes`,
`BatchMode=yes` and a 15 second connect timeout. No wildcard `safe.directory` is configured: ensure the
vault and worktrees have the configured ownership. Existing deployments must migrate these mounts and
pin the host key before restarting.

Then initialize dedicated login state:

```sh
mkdir -p agent-auth/claude agent-auth/codex
printf '{}' > agent-auth/claude.json
docker compose build
docker compose run --rm --no-deps brain-app claude auth login
docker compose run --rm --no-deps brain-app codex login --device-auth
```

The mounted files must be owned by `BRAIN_UID` /
`BRAIN_GID`. Only container-specific credentials live under `agent-auth/`; do not point `AGENT_AUTH_DIR`
at your home directory. They remain writable for token refresh, without exposing host CLI hooks or settings.
The application code under `/app` is owned by root. Compose drops capabilities and enables
`no-new-privileges`. Claude's file permissions are scoped to the worktree; Bash, hooks, project settings,
and MCP are disabled. Codex retains its workspace-write sandbox and disabled network access. The
sandbox restricts writes; do not assume that it hides every readable host/container file.

## 3. Configure

Create `.env` next to `compose.yaml` (it is git-ignored; never commit it):

```sh
# Required
GIT_AUTHOR_NAME=Your Name
GIT_AUTHOR_EMAIL=you@example.com

# Where things live on the host (defaults: ./vault, ./data, ./deploy_key)
VAULT_DIR=/home/you/brain/vault
DATA_DIR=/home/you/brain/data
DEPLOY_KEY=/home/you/brain/deploy_key

# The user and group of the account that logged the CLIs in: output of `id -u` and `id -g`
BRAIN_UID=1000
BRAIN_GID=1000

# Optional
GIT_REMOTE=origin
ALLOWED_USER=you@example.com
TZ=Europe/Rome
# AGENT_PROVIDERS=claude,codex   (empty disables the chat)
# CLAUDE_MODEL=sonnet  CLAUDE_DEEP_MODEL=opus  CODEX_MODEL=...  AGENT_REVIEW=guarded
```

`ALLOWED_USER` is your Tailscale login (the email shown in the admin console). When set, the app answers
401 to every request whose `Tailscale-User-Login` header, which Tailscale Serve adds, differs. Leave it
unset only if the tailnet has no other users. `DATA_DIR` must be writable by `BRAIN_UID`.

## 4. Build and start

```sh
docker compose build
docker compose up -d
docker compose ps        # "healthy" after a few seconds
curl -s http://127.0.0.1:3000/api/health
```

Agent CLI versions are build arguments (`CLAUDE_CODE_VERSION`, `CODEX_VERSION`); set them under
`build.args` in `compose.yaml` to change them.

## 5. Publish on the tailnet

```sh
tailscale serve --bg --https=443 http://127.0.0.1:3000
tailscale serve status
```

The app is now at `https://<machine>.<tailnet>.ts.net`. Do not use `tailscale funnel`: that is the public
internet.

## 6. Install on the phone

Open the URL in Safari on the phone (signed into the tailnet), tap Share, then Add to Home Screen. It opens
on Chat, full screen. The service worker caches only the app shell; all data is live, so offline shows the
shell without content.

## Updating

```sh
git pull
docker compose build
docker compose up -d
```

The vault is untouched; `DATA_DIR` survives. Old images can be removed with `docker image prune`.

## Backups

- `DATA_DIR` holds `app.db` (chat threads and run history). Stop the container, copy the directory (or
  `sqlite3 app.db ".backup ..."` while running), then start it again. The agent worktrees inside can be
  skipped; they are disposable.
- The vault is backed up by its git remote.
- `agent-auth/` holds dedicated CLI logins; if lost, repeat the container login commands.

## Troubleshooting

- **Sync conflict banner.** A pull produced a merge conflict; the app stops writing. Resolve it in the
  clone (`git -C "$VAULT_DIR" status`, fix the files, commit) or abort with `git merge --abort`, then
  reload. The banner clears on the next successful sync.
- **Chat says the CLI is logged out.** Repeat the container login commands above;
  the mounted directories update in place, no restart needed. If it persists, check that `BRAIN_UID`
  matches that user (`docker compose exec brain-app id`).
- **`Permission denied (publickey)` on sync.** The key is not a deploy key with write access, or its mode is
  not `600`: `docker compose exec brain-app ssh -T -i /home/brain/.ssh/deploy_key git@<host>`.
- **401 on every request.** `ALLOWED_USER` differs from your Tailscale login, or you are reaching the app
  without Tailscale Serve (the header is missing). Check `docker compose logs brain-app`.
- **Unhealthy container.** `docker compose logs brain-app`; most often `VAULT_DIR` is not a git clone or
  `DATA_DIR` is not writable by `BRAIN_UID`.
