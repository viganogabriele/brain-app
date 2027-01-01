# Deploying brain-app

One Docker image on a server you own. Two ways to reach it:

- **A. Public internet**, behind Caddy (automatic HTTPS), with sign-in through your OpenID Connect
  provider (Pocket ID). The app itself checks every request; Caddy is only the TLS front door.
- **B. Tailscale only**: no public port; Tailscale Serve publishes it on your tailnet and the app trusts
  the `Tailscale-User-Login` header it adds.

Anyone signed in can read and edit the vault. Follow the steps in order and run the checklist at the end.

Placeholders below: `brain.example.com` (the app), `id.example.com` (Pocket ID), `you/vault` (the private
GitHub repository of the vault). Replace them everywhere.

## Prerequisites

- A Linux server with Docker and the compose plugin (Compose ≥ 2.24), git, and for path A ports 80 and 443
  reachable from the internet. For path B, Tailscale installed and HTTPS enabled for the tailnet.
- The vault in a **private** GitHub repository (it may be empty).
- Pocket ID already running at `https://id.example.com` (path A).

## 1. Get the code and the configuration file

```sh
git clone https://github.com/<owner>/brain-app.git ~/brain
cd ~/brain
cp .env.example .env
chmod 600 .env
mkdir -p vault data
id -u
id -g
```

Set `BRAIN_UID` and `BRAIN_GID` in `.env` to the two numbers printed above. Run these commands as the
non-root owner of the deploy key. If you change `VAULT_DIR` or `DATA_DIR`, create those directories as
the same user before starting Compose. Docker can otherwise create root-owned directories that the app
cannot write to.

Every value is described in [`.env.example`](../.env.example). The app validates them when it starts and
stops with a message naming each wrong one.

## 2. Deploy key for the vault

Create a key that can read and write the vault repository and nothing else:

```sh
ssh-keygen -t ed25519 -N '' -C brain-app-deploy -f ~/brain/deploy_key
chmod 600 ~/brain/deploy_key
```

On GitHub: **you/vault → Settings → Deploy keys → Add deploy key**, paste `deploy_key.pub`, tick **Allow
write access**. Never reuse a personal key. In `.env`:

```sh
VAULT_REPO=git@github.com:you/vault.git
VAULT_DIR=./vault
DEPLOY_KEY=./deploy_key
```

On first start the app clones `VAULT_REPO` into `VAULT_DIR` (empty for a fresh clone). An empty
repository works: the first change made in the app creates its `main` branch. An existing clone is used as
it is.

The app reaches the remote only over SSH (`git@host:path` or `ssh://`), HTTPS or a local path (`file://`). It
does not start with a `VAULT_REPO` or `GIT_REMOTE` that uses `http://`, `git://` or another protocol, and an
existing clone with such a remote shows a sync error until you change it with `git remote set-url`. The app
never runs the clone's git hooks, and writes a symlink from the repository as a plain file. If your vault has
symlinks and you run git yourself in `VAULT_DIR`, first run `git config core.symlinks false` there.

GitHub's SSH host keys are pinned in [`deploy/github_known_hosts`](../deploy/github_known_hosts) (copied
from `https://api.github.com/meta`, checked against the fingerprints GitHub publishes at
docs.github.com → "GitHub's SSH key fingerprints"):

```
SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU (ED25519)
SHA256:p2QAMXNIC1TJYWeIOttrVc98/R1BUFWu3/LiyKgUfQM (ECDSA)
SHA256:uNiVztksCsDhcc0u9e8BujQXVUpKZIDTMczCvj3tD2s (RSA)
```

`ssh-keygen -lf deploy/github_known_hosts` prints the same three lines. SSH runs with
`StrictHostKeyChecking=yes`: a different key stops the sync instead of trusting it. For another host, put
its verified keys in a file and set `KNOWN_HOSTS` to it.

## 3. Create the OIDC client in Pocket ID (path A)

In Pocket ID, as an admin:

1. **User Groups → Add group**: name `brain`. Add yourself (and nobody else) to it.
2. **OIDC Clients → Add OIDC Client**:
   - **Name**: `brain`
   - **Callback URLs**: `https://brain.example.com/auth/callback` (exactly; no trailing slash, no wildcard)
   - **Logout Callback URLs**: `https://brain.example.com/auth/logged-out`
   - **Public Client**: off (brain-app keeps a client secret)
   - **PKCE**: on (brain-app always sends a S256 code challenge)
   - **Allowed User Groups**: `brain` (Pocket ID then refuses anyone else before they reach the app)
3. Save, then copy the **Client ID** and **Client Secret** (the secret is shown once).

In `.env`:

```sh
AUTH_MODE=oidc
PUBLIC_URL=https://brain.example.com
BRAIN_DOMAIN=brain.example.com
ACME_EMAIL=you@example.com
OIDC_ISSUER_URL=https://id.example.com
OIDC_CLIENT_ID=<client id>
OIDC_CLIENT_SECRET=<client secret>
OIDC_ALLOWED_GROUPS=brain
SESSION_SECRET=<output of: openssl rand -base64 48>
```

Caddy requires `BRAIN_DOMAIN` at startup. `ACME_EMAIL` is optional. Its access and error logs omit the
request URI, Referer and redirect Location to keep sign-in codes and logout tokens out of logs.

The app has its own allowlist on top of Pocket ID's: `OIDC_ALLOWED_SUBJECTS` (your user id in Pocket ID,
the most stable choice), `OIDC_ALLOWED_EMAILS` (verified emails only) and `OIDC_ALLOWED_GROUPS` (from the
`groups` scope). At least one must be set; a match on any is enough. After your first sign-in, the server log
has a line `{"kind":"security","event":"login","sub":"…"}`: you can move to `OIDC_ALLOWED_SUBJECTS=<that sub>`.

Changing the provider, the client or any `OIDC_ALLOWED_*` value and restarting signs everyone out, so a
person you remove from the allowlist loses access at once. Removing someone only from a group in Pocket ID
takes effect at their next sign-in. In both cases, also revoke the MCP tokens that person created: tokens
are independent of sign-in and keep working until they expire or you revoke them.

What the app does: Authorization Code flow with PKCE (S256), `state` bound to the browser by a short-lived
encrypted cookie, `nonce`; discovery from `${OIDC_ISSUER_URL}/.well-known/openid-configuration`; the ID token's
signature is checked against the provider's JWKS (cached, fetched again when a new key id appears), as are
`iss`, `aud`, `exp` and `nonce`. Sessions are opaque random ids in a `__Host-brain-session` cookie (HttpOnly,
Secure, SameSite=Lax, Path=/), stored in `app.db` by keyed hash, with an idle limit (`SESSION_IDLE_MINUTES`,
7 days) and an absolute one (`SESSION_ABSOLUTE_HOURS`, 7 days); a new id on every sign-in; Sign out revokes it,
clears what the app stored in that browser and ends the Pocket ID session too.

## 4. Build the image

Run `docker compose build` from the project directory.

The base images are named by tag, and a tag can move to another image. For repeatable builds, pin them to a
digest you have checked (`docker buildx imagetools inspect <image>` prints it): `NODE_IMAGE` for the app
(`docker compose build --build-arg NODE_IMAGE=node:24-bookworm-slim@sha256:…`) and `image:` of `caddy` in
`compose.yaml`. Update the digests regularly, or you stop getting security fixes.

## 5. DNS

Create an `A` (and `AAAA` if the server has IPv6) record `brain.example.com` → the server's public address.
Check before starting: `dig +short brain.example.com`. Caddy obtains the certificate from Let's Encrypt on
first start, which needs ports 80 and 443 open to the internet.

## 6. First start

Path A (public, Caddy + OIDC):

```sh
docker compose up -d --build
docker compose ps            # brain-app "healthy", caddy "running"
docker compose logs -f brain-app
```

Path B (Tailscale only): omit `BRAIN_DOMAIN` and `ACME_EMAIL`. Set `AUTH_MODE=tailscale`, `ALLOWED_USER=<your tailscale login>` and
`PUBLIC_URL=https://<machine>.<tailnet>.ts.net` in `.env` (required: the app refuses any other `Host`), then

```sh
docker compose -f compose.yaml -f deploy/compose.tailscale.yaml up -d --build brain-app
tailscale serve --bg --https=443 http://127.0.0.1:3000
```

The app is at `https://<machine>.<tailnet>.ts.net`. Never `tailscale funnel` it. The Tailscale mode refuses
to start with `TRUST_PROXY=true` (that is, behind Caddy): only Tailscale Serve may vouch for the
`Tailscale-User-Login` header, which Caddy also strips from incoming requests.

> **Trust boundary for Tailscale mode:** `deploy/compose.tailscale.yaml` publishes `127.0.0.1:3000` on the
> host and trusts `Tailscale-User-Login` based on network topology alone. Any local process on the host (or
> another container attached to the same Docker network) can reach port `3000` and forge that header. Web
> pages count too: a page open in a browser on the host can try to reach a loopback port (DNS rebinding), and
> only the app's `Host` check stops it. Only use Tailscale mode on a single-tenant host you fully control,
> or run Tailscale as a sidecar sharing the container's network namespace without publishing port `3000`.
>
> As a precaution, use Docker Engine 28 or later (`docker version`) when you publish the port. Older engines
> could expose a port published on `127.0.0.1` to other machines on the same local network segment. With an
> older engine, use the sidecar.

> **Vault check command:** `.brain/schema.json` `check` commands are disabled by default. Configure
> `BRAIN_CHECK_COMMAND` in `.env` instead of enabling `ALLOW_VAULT_CHECK=true`. Enabling
> `ALLOW_VAULT_CHECK=true` means anyone with push access to the vault repository can execute commands as
> the `brain-app` server user. So does a `BRAIN_CHECK_COMMAND` that runs a file of the vault, such as
> `python3 tools/check.py`. The check's clean environment is not a sandbox
> ([`SECURITY.md`](../SECURITY.md)).

To use a check, copy the script out of the vault, read it, and mount it read-only. The app starts it in the
vault's folder, so it must take the vault from the working directory, as
[`examples/vault/tools/check.py`](../examples/vault/tools/check.py) does. Put this in `compose.override.yaml`,
next to `compose.yaml`:

```yaml
services:
  brain-app:
    volumes:
      - ./check.py:/etc/brain/check.py:ro
```

and `BRAIN_CHECK_COMMAND=python3 -I /etc/brain/check.py` in `.env`. Path A reads the override file by itself;
in path B add `-f compose.override.yaml` to the command. When the vault's copy changes, read it again before
you copy it again.

How the containers are set up: brain-app has no published port in path A (only Caddy reaches it, on the
compose network), runs as `BRAIN_UID` with every capability dropped, `no-new-privileges` and a read-only root
filesystem (writable: the vault, the data folder, and in-memory `/tmp` and home); logs
rotate at 3 × 10 MB per container. Memory and process limits (`mem_limit`, `pids_limit` in `compose.yaml`)
keep a runaway container from taking the host down. It refuses to start without sign-in on a non-loopback address
(`AUTH_MODE=none` is for development on 127.0.0.1 only), or when `PUBLIC_URL`, `TRUST_PROXY` or the `OIDC_*`
client settings describe a published server while `AUTH_MODE` is missing or `none`. In `oidc` mode it ignores
any `Tailscale-User-Login` header, and in both modes it refuses any `Host` other than `PUBLIC_URL`'s. The data
folder and `app.db` are readable only by the app's user, and must be outside the vault.

## 7. Post-deploy checklist

Run these from another machine:

```sh
# No cookie: the API answers 401, pages redirect to sign-in.
curl -s -o /dev/null -w '%{http_code}\n' https://brain.example.com/api/meta          # 401
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' -H 'Accept: text/html' \
  https://brain.example.com/tasks                                                     # 302 …/auth/login?returnTo=%2Ftasks
curl -s -o /dev/null -w '%{http_code}\n' https://brain.example.com/assets/x.js        # 401
curl -s -o /dev/null -w '%{http_code}\n' https://brain.example.com/api/health         # 401 (health is loopback-only)
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://brain.example.com/mcp        # 401 (Bearer token required)

# Forged headers change nothing.
curl -s -o /dev/null -w '%{http_code}\n' -H 'Tailscale-User-Login: you@example.com' \
  https://brain.example.com/api/meta                                                  # 401

# Security headers.
curl -sI https://brain.example.com/auth/logged-out | grep -iE \
  'strict-transport|content-security|referrer-policy|permissions-policy|cross-origin-opener|x-frame|x-content-type'
```

Expect `Strict-Transport-Security: max-age=31536000; includeSubDomains`, a `Content-Security-Policy` whose `style-src` has a
`'nonce-…'` and no `'unsafe-inline'`, `Referrer-Policy: same-origin`, `Permissions-Policy` (camera and
geolocation off, microphone self), `Cross-Origin-Opener-Policy: same-origin`, `X-Frame-Options: SAMEORIGIN`
and `X-Content-Type-Options: nosniff`.

Then, in a browser, the manual checklist (passkeys cannot be automated):

- [ ] `https://brain.example.com/tasks` goes to Pocket ID; after the passkey you land on **Tasks** (the page
      you asked for), not on the home page.
- [ ] The account menu (sidebar bottom; Browse on the phone) shows your name and avatar.
- [ ] A Pocket ID account **outside** the `brain` group is refused by Pocket ID; one inside the group but not
      on the app's allowlist (remove it from `OIDC_ALLOWED_*` to try) sees brain's "Access denied" page.
- [ ] **Sign out** ends the session (the back button does not bring the app back) and signs you out of
      Pocket ID too; "Sign in again" asks for the passkey.
- [ ] Two devices signed in at once both work; signing out on one leaves the other signed in.
- [ ] Leave a tab open past `SESSION_IDLE_MINUTES` (set it to 5 to try): the next action brings you through
      sign-in and back to the same page; live updates resume.
- [ ] Stop Pocket ID (`docker stop pocket-id`), open the app signed out: brain's "Sign-in unavailable" page,
      not an error trace.
- [ ] `docker compose logs brain-app | grep '"kind":"security"'` shows the sign-in, the denial and the
      sign-out, without any token.
- [ ] On the phone: install the PWA (Share → Add to Home Screen); it opens, signs in, and after signing out
      it shows the sign-in page, not a cached app.

## Rehearse locally (no domain, no Pocket ID)

The same compose file, with a fake provider and Caddy's local certificates instead of Let's Encrypt:

```sh
cp .env.example .env
# In .env: GIT_AUTHOR_NAME/EMAIL; VAULT_REPO= (empty); BRAIN_DOMAIN=brain.localhost;
# PUBLIC_URL=https://brain.localhost:8443; OIDC_ISSUER_URL=https://id.localhost:8443;
# OIDC_CLIENT_ID=brain; OIDC_CLIENT_SECRET=anything; OIDC_ALLOWED_GROUPS=brain;
# SESSION_SECRET=$(openssl rand -base64 48); BRAIN_UID=$(id -u); BRAIN_GID=$(id -g)
mkdir -p data && touch deploy_key
mkdir -p vault && cp -r examples/vault/. vault/ && git -C vault init -q -b main && git -C vault add -A && \
  git -C vault -c user.name=t -c user.email=t@t commit -qm init
docker compose -f compose.yaml -f deploy/test/compose.test.yaml up -d --build
curl -sk -o /dev/null -w '%{http_code}\n' https://brain.localhost:8443/api/meta   # 401
```

Open `https://brain.localhost:8443`, accept the local certificate: sign-in happens without a password as
`johndoe` in group `brain`. Never expose the fake provider. `docker compose -f compose.yaml -f
deploy/test/compose.test.yaml down -v` removes everything.

## Backups

- **`DATA_DIR`** holds `app.db` (tasks, preferences, sessions) and its write-ahead log
  `app.db-wal`. Copy them together while the app is stopped, or take a consistent copy while it runs:

  ```sh
  docker compose exec -w /app/server brain-app node -e "require('better-sqlite3')('/data/app/app.db').backup('/data/app/backup.db').then(()=>console.log('ok'))"
  cp data/backup.db /safe/place/app-$(date +%F).db
  ```

  Restoring: stop, put the file back as
  `app.db`, delete any `app.db-wal` and `app.db-shm` next to it, start.

- **The vault** is backed up by its GitHub repository (every change is a commit that the app pushes); the
  sync status in the top bar shows commits waiting to be pushed.
- **`.env`, `deploy_key`**: keep a copy somewhere safe; without them you recreate the key, the
  OIDC secret (sessions survive only with the same `SESSION_SECRET`).

## Updating and rolling back

```sh
cd ~/brain
git fetch && git log --oneline HEAD..origin/main     # what is coming
git rev-parse HEAD > .previous-release               # remember where you were
git pull
docker compose up -d --build
docker compose ps
```

Rolling back: back up `app.db` first (database migrations run forward only), then

```sh
git checkout "$(cat .previous-release)"
docker compose up -d --build
```

and restore the `app.db` copied before the update if the newer version had migrated it. Old images:
`docker image prune`.

### Update from signed tags

`git pull` installs whatever `main` holds: anyone who can push there runs code on your server. Prefer signed
tags, above all for an unattended updater. Put the public key you trust in the keyring of the host user that
updates, then:

```sh
git fetch --tags
git verify-tag <tag>                                 # stop if this fails
git merge-base --is-ancestor HEAD <tag>              # stop if this fails: the tag is older
git checkout <tag>
docker compose up -d --build
```

The second check matters because an old tag stays correctly signed: without it, someone could make the
updater reinstall a version with known holes. If there is no signed tag for the version you want, review the
commits and sign a tag yourself.

### Host updater handshake (opt-in)

When a separate host process checks for and installs updates (for example on a 30-minute timer plus
an on-demand path trigger), `brain-app` can display deployment status and expose an **Update now**
button to the signed-in owner via an opt-in, two-directory filesystem handshake.

`brain-app` **never** runs shell commands, accepts branch/commit/command parameters, or talks to
Docker, `systemd`, or any host service manager. Its HTTP handlers only read a bounded, validated
status file and write one parameterless request marker.

#### Environment variables

All three variables are optional and disabled by default:

| Variable              | Description                                                                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UPDATER_STATUS_DIR`  | Normalized absolute path to the directory where the host writes `status.json` (mount `:ro` inside the container).                                                            |
| `UPDATER_REQUEST_DIR` | Normalized absolute path to the separate directory where `brain-app` writes one coalesced `request.json` marker (mount `:rw` inside the container).                          |
| `BRAIN_REVISION`      | Optional running build/commit identifier (`^[0-9A-Za-z._-]{1,64}$`, also supported as a Docker build arg). Takes precedence over `status.json`'s `runningRevision` when set. |

Startup validation rules:

- Leave both `UPDATER_STATUS_DIR` and `UPDATER_REQUEST_DIR` unset to disable updater integration
  (safe default: the dashboard control stays hidden and `POST /api/update/request` is refused).
- Setting only one of the two directories fails startup.
- Both must be normalized absolute paths (no `..` segments, no NUL bytes, not `/`) pointing to
  **separate, non-overlapping** directories (neither identical nor nested inside the other).
- Requesting updates (`POST /api/update/request`) is only enabled when owner authentication is
  configured (`AUTH_MODE=oidc` or `AUTH_MODE=tailscale`). Under `AUTH_MODE=none`, `canRequest` is
  `false` and `POST /api/update/request` always returns `403`.
- Update endpoints (`/api/update` and `/api/update/request`) sit behind owner authentication, Host
  validation, `Cache-Control: no-store`, and same-origin CSRF checks, and are never exposed on
  shared-task `/share` guest routes.

#### Ownership and mount assumptions

Keep the two directories strictly separated on the host and in container mounts:

- **`UPDATER_STATUS_DIR`** (host-owned, container read-only):
  - Mount into the container with `:ro` so `brain-app` cannot modify or forge updater status.
  - Owned by the host updater account with group `BRAIN_GID` (for example `root:${BRAIN_GID}`,
    directory mode `0750`, `status.json` mode `0640`).
- **`UPDATER_REQUEST_DIR`** (app-writable, host-consumed):
  - Mount into the container with `:rw`.
  - Owned by `${BRAIN_UID}` so `brain-app` can create temporary files, hard-link `request.json`, and
    clean up temp files (for example `${BRAIN_UID}:<updater-group>` mode `2770`, or
    `${BRAIN_UID}:${BRAIN_GID}` mode `0750` when the host updater runs as a privileged account that
    can read and unlink files in the directory).
  - `brain-app` creates `.request.<uuid>.tmp` and publishes `request.json` with mode `0640` (no
    world access).
- Keep the host updater's lock file, backup directory, and git checkout **outside** both mounted
  directories.

#### Filesystem contract (`schemaVersion: 1`)

**1. Host-written status: `<UPDATER_STATUS_DIR>/status.json`**

- Must be a regular file (never a symlink — `brain-app` opens with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`
  and verifies `fstat().isFile()`).
- Maximum size: **16 KiB** (`16384` bytes). Oversized, symlinked, or malformed files are rejected
  with a sanitized error without leaking host paths.
- Before the host's first check, `status.json` may be absent (`ENOENT`), which `brain-app` treats
  as idle with no checks yet.
- Exact JSON shape (unknown keys are stripped):

```json
{
  "schemaVersion": 1,
  "state": "idle",
  "runningRevision": "cffce9e1234567890abcdef1234567890abcdef1",
  "targetRevision": null,
  "releaseBranch": "main",
  "lastCheckedAt": "2026-12-20T21:30:00.000Z",
  "lastOutcome": "up-to-date",
  "lastOutcomeAt": "2026-12-20T21:30:04.000Z",
  "lastMessage": "Already on latest CI-passing commit.",
  "lastRequestId": "550e8400-e29b-41d4-a716-446655440000",
  "updatedAt": "2026-12-20T21:30:04.000Z"
}
```

- `schemaVersion`: required literal `1`.
- `state`: required `"idle" | "checking" | "updating"`.
- `runningRevision`, `targetRevision`: optional/nullable strings matching `^[0-9A-Za-z._-]{1,64}$`.
- `releaseBranch`: optional/nullable string matching `^[0-9A-Za-z._/-]{1,64}$` (no `..`, no leading/trailing `/`).
- `lastCheckedAt`, `lastOutcomeAt`, `updatedAt`: optional/nullable ISO-8601 UTC datetimes.
- `lastOutcome`: optional/nullable `"up-to-date" | "updated" | "skipped" | "failed" | "rolled-back"`.
- `lastMessage`: optional/nullable single-line summary, max 240 chars, no control characters (`< 0x20` or `0x7f`).
- `lastRequestId`: optional/nullable UUID of the last consumed request marker.

**2. App-written coalesced request marker: `<UPDATER_REQUEST_DIR>/request.json`**

- Maximum size: **4 KiB** (`4096` bytes). Always a regular file, never a symlink.
- Strictly parameterless — `POST /api/update/request` rejects any query parameters (other than the
  app's standard `private`) and any body other than empty or `{}` with `400`.
- Exact JSON shape:

```json
{
  "schemaVersion": 1,
  "requestId": "550e8400-e29b-41d4-a716-446655440000",
  "requestedAt": "2026-12-20T21:45:00.000Z"
}
```

- Atomic publish and coalescing by `brain-app`:
  1. Concurrent in-process HTTP calls share one single-flight operation (`coalesced: true` for
     secondary callers).
  2. If `status.json` already reports `state: "checking"` or `"updating"`, `brain-app` returns
     `202` (`outcome: "in-progress"`, `coalesced: true`) without creating a marker file.
  3. If `request.json` already exists, `brain-app` returns `202` (`outcome: "coalesced"`,
     `coalesced: true`) with the existing `requestId` and `requestedAt`.
  4. Otherwise, `brain-app` writes `.request.<uuid>.tmp` (`O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW`,
     mode `0640`), calls `datasync()`, publishes via `link(tmp, request.json)`, and always unlinks
     `.request.<uuid>.tmp`. If `link()` hits `EEXIST`, it coalesces with the winning marker without
     overwriting it.

#### Host consumption and avoiding races

To ensure scheduled 30-minute runs and on-demand **Update now** triggers execute the same workflow
safely without races or duplicate runs:

1. **Serialize all runs with a host-private lock**: acquire a non-blocking exclusive lock
   (`flock -n`) on a lock file outside the container mounts (for example `/run/brain-updater/updater.lock`).
   If another run already holds the lock, exit `0` cleanly — the active run will handle updates.
2. **Watch one file, and do not read it in place**: only watch for the exact file
   `<UPDATER_REQUEST_DIR>/request.json` (never `.request.*.tmp` dot-files). The container can write to this
   directory, so it can replace the file between a check and a read. Move it away first (step 3).
3. **Consume before fetching/building**: after acquiring the lock, atomically record `state: "checking"`
   in `status.json` (write a temp file in `UPDATER_STATUS_DIR`, fsync, `rename()` over `status.json`),
   then immediately consume `request.json` **before** fetching or building:
   - `rename()` it into a private directory on the same filesystem, outside both mounts, that only the
     updater can write to.
   - Open the moved file with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`. On that open descriptor, check with
     `fstat` that it is a regular file, read at most 4 KiB plus one byte, and refuse anything longer or not
     valid JSON. Only then use `requestId`, and only as a UUID. Never open the path a second time.
   - Delete the moved file. A refused file is still consumed.
   - Consuming up front prevents `systemd.path` / file watchers from re-triggering in a tight loop
     if a build or verification fails.
   - Because `status.json` is already `"checking"` or `"updating"`, any **Update now** clicks during
     the run coalesce into `"in-progress"` in `brain-app` instead of queuing duplicate work.
4. **Update status atomically at every transition**: write `<UPDATER_STATUS_DIR>/.status.<pid>.tmp`,
   `fsync`, and `rename()` over `<UPDATER_STATUS_DIR>/status.json` when entering `"checking"`,
   entering `"updating"`, and finishing back to `"idle"` with `lastCheckedAt`, `lastOutcome`,
   `lastOutcomeAt`, `lastMessage`, `lastRequestId`, and `runningRevision`.
5. **Handle late arrival cleanly**: if `request.json` was written in the brief window between the
   previous run finishing and the lock releasing, either run one extra pass if `request.json` still
   exists before releasing the lock or let the path watcher start the next run once the lock is free.

#### HTTP API summary

| Method & Path              | Auth & Guards                                                                                                               | Responses                                                                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/update`          | Owner auth (`oidc` or `tailscale`), Host check, `Cache-Control: no-store`                                                   | `200` `UpdateStatus` (`configured: false` when unset); `400` unexpected query; `401` unauthenticated                                                                                                            |
| `POST /api/update/request` | Owner auth (`oidc` or `tailscale`), Host check, same-origin CSRF, rate limit (20/min/IP), parameterless body (`""` or `{}`) | `202` `UpdateRequestResult` (`queued`, `coalesced`, or `in-progress`); `400` unexpected params/body; `401` unauthenticated; `403` CSRF or `AUTH_MODE=none`; `429` rate-limited; `503` unconfigured or I/O error |

## GitHub for project pages (optional)

Project pages list a repository's open pull requests and issues. For private repositories, create a
**fine-grained personal access token** (GitHub → Settings → Developer settings → Fine-grained tokens):

- **Repository access**: _Only select repositories_, the project repositories (not the vault: it uses the
  deploy key).
- **Permissions → Repository**: _Metadata: Read-only_ (mandatory), _Pull requests: Read-only_,
  _Issues: Read-only_. Nothing else; no account permissions.
- An expiry date you will notice (90 days), then `GH_TOKEN=github_pat_…` in `.env`.

The token is read by the server only; it never reaches the browser or an API response.

## Troubleshooting

- **The app does not start; the log says "Invalid configuration"**: it lists every variable to fix.
- **"Sign-in unavailable"**: the server cannot reach `OIDC_ISSUER_URL` (`docker compose exec brain-app
  node -e "fetch(process.env.OIDC_ISSUER_URL+'/.well-known/openid-configuration').then(r=>console.log(r.status))"`).
- **"That sign-in could not be completed"**: the callback did not match the request (opened in another
  browser, older than ten minutes, or the Callback URL in Pocket ID differs from `PUBLIC_URL/auth/callback`).
- **"Access denied" for yourself**: the `OIDC_ALLOWED_*` values do not match; the security log line shows
  the `sub` and email the provider sent.
- **Sync error in the top bar**: click it for the reason (no network, a key GitHub refused, a host key
  mismatch) and Retry. `Permission denied (publickey)`: the deploy key lacks write access or its mode is not
  `600`. A **sync conflict** stops writing: resolve it in `VAULT_DIR` (`git status`, fix, commit) or
  `git merge --abort`; the banner clears on the next sync.
- **Unhealthy container**: `docker compose logs brain-app`; most often `DATA_DIR` or `VAULT_DIR` are not
  writable by `BRAIN_UID`.
