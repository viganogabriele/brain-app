# Slice: deploy (Phase 3, part one: everything local, nothing on a server)

## Goal

Package brain-app for an always-on machine: a multi-stage Docker image, `compose.yaml`, a healthcheck, the
`ALLOWED_USER` header check, the PWA (manifest, icons, service worker for the app shell only) and
`docs/deploy.md`. The image must run the app, `git`, `python3` (vault check commands) and both agent CLIs,
with the CLIs' login state mounted from the host. You do not deploy anything anywhere.

## Read

SPEC §7 (all), §3.2 (sync: push/pull), §4.2 (the CLIs), §8 (stack), §5.1 (phone). `docs/decisions.md`.
Code you build on (read, do not change unless listed): `server/src/main.ts`, `server/src/http/app.ts`,
`server/src/config.ts`, `web/index.html`, `web/vite.config.ts`, `package.json` scripts.

## You own

- `Dockerfile`, `.dockerignore`, `compose.yaml`, `docs/deploy.md`
- `server/src/http/access.ts` (Hono middleware) and `server/src/http/routes/health.ts`
  (`GET /api/health` → `{ ok: true, version }`), both exported for the lead to wire in `app.ts`; tests in
  `server/test/http/access.test.ts`
- `web/public/manifest.webmanifest`, `web/public/icons/*` (generate simple icons yourself: a lime
  `#B6F25C` diamond on `#060708`, SVG plus 192 and 512 PNG and a 180 apple-touch PNG — write them with a
  small Node script you keep in `scripts/make-icons.mjs`, no new dependencies; plain zlib + PNG encoding is
  fine), `web/public/sw.js`, `web/src/lib/pwa.ts` (registers the worker in production only) and the
  `<link>`/`<meta>` tags in `web/index.html`; tests in `web/test/pwa/*`

## Rules

- **Access**: when `ALLOWED_USER` is set, every request whose `Tailscale-User-Login` header is missing or
  different gets 401 with `ApiError` code `forbidden-user` (HTML pages too: a plain text 401). Exempt only
  `GET /api/health` from loopback addresses (the container healthcheck). Compare case-insensitively after
  trimming. When unset, no check.
- **Service worker**: caches the app shell (index.html, the hashed JS/CSS and font assets) on install,
  serves navigations network-first with the cached `index.html` as offline fallback, serves hashed assets
  cache-first, and **never** caches or intercepts `/api/*` (data is always live, SPEC §7). Versioned cache
  name; old caches deleted on activate.
- **Manifest**: name "brain", `start_url` `/chat` (decisions), `display: standalone`, theme and background
  `#060708`, the icons.
- **Dockerfile**: stage 1 (`node:24-bookworm-slim`, corepack pnpm) installs with the frozen lockfile and
  builds the web app (`pnpm --filter @brain/web build`); stage 2 is the runtime: `node:24-bookworm-slim`,
  `git`, `python3`, `ca-certificates`, `openssh-client` (git over SSH with the deploy key), `tini`; the agent
  CLIs installed globally with npm (`@anthropic-ai/claude-code`, `@openai/codex`; pin versions via build
  args defaulting to the versions installed on the build machine: Claude Code 2.1.304, codex 0.163.0); a
  non-root user `brain` (uid/gid 1000 by build arg); the workspace with production dependencies only
  (`server/`, `shared/`, the built `web/dist`); `WEB_DIST=/app/web/dist`, `HOST=0.0.0.0`, `PORT=3000`,
  `VAULT_PATH=/data/vault`, `DATA_PATH=/data/app`; `ENTRYPOINT ["tini","--"]`, `CMD ["node","server/src/main.ts"]`;
  `HEALTHCHECK` with node's fetch on `/api/health`. Git must trust the mounted vault
  (`safe.directory`) and use the identity from `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`.
- **compose.yaml**: one service `brain-app`, `restart: always`, `ports: ["127.0.0.1:3000:3000"]` (localhost
  only; Tailscale Serve publishes it), volumes for the vault clone, app data, `~/.claude`, `~/.claude.json`,
  `~/.codex` and the deploy key (read-only), environment from `.env` (documented, never committed).
- **docs/deploy.md** (for the owner, concise): prerequisites; creating a deploy key that can write only to
  the vault repository and cloning the vault with it; building and starting with compose; how the CLI logins
  reach the container (log in on the host as the same uid, mount the directories read-write since the CLIs
  refresh tokens); `tailscale serve --bg --https=443 http://127.0.0.1:3000` and the resulting
  `https://<machine>.<tailnet>.ts.net` URL; `ALLOWED_USER`; installing the PWA from Safari; updating; backups
  of `DATA_PATH`; troubleshooting (sync conflict banner, CLI logged out). No secrets, no real names.

## Tests that define done

1. `access.test.ts`: allowed, missing, wrong, case/whitespace, health exemption only from loopback, unset.
2. `web/test/pwa/*`: the manifest parses and has the required keys; the service worker's fetch handler
   (load `sw.js` in a small harness with fake `caches`/`fetch`) never intercepts `/api/*`, caches the shell
   on install, falls back to `index.html` offline.
3. `docker build .` succeeds and `docker run` of the image with a copy of the example vault answers
   `/api/health` and `/api/meta` (the lead runs this outside the sandbox if you cannot; say so).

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
