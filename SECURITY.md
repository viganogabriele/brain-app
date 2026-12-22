# Security Policy

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.

Instead, use GitHub's **Private Vulnerability Reporting** feature on this repository (Security → Advisories → Report a vulnerability).

Include:

- A description of the issue and its potential impact.
- Minimal steps to reproduce (or a proof of concept).
- Any suggested mitigation or fix, if you have one.

We will acknowledge reports as soon as possible and coordinate a fix before public disclosure.

## Scope & Trust Boundaries

- **Vault repository trust**: `brain-app` does not execute `.brain/schema.json` `check` commands by default. If you opt in via `ALLOW_VAULT_CHECK=true`, anyone with push access to the vault repository can execute commands as the server process. Prefer `BRAIN_CHECK_COMMAND` configured on the server instead.
- **Privacy toggle (`?private=1`)**: The privacy toggle is a UI visibility filter for screen-sharing and everyday browsing, not an access control boundary. Any authenticated session can request private items.
- **Tailscale mode (`AUTH_MODE=tailscale`)**: Relies on host/network topology so only Tailscale Serve can reach the server port and set `Tailscale-User-Login`. Never expose the container port to untrusted networks or combine with `TRUST_PROXY=true`.
- **Host updater handshake (`UPDATER_STATUS_DIR` / `UPDATER_REQUEST_DIR`)**: Disabled by default. When configured, `brain-app` only reads bounded, schema-validated JSON from a separate read-only status directory and writes one parameterless coalesced marker file to a separate request directory. Requesting updates requires owner authentication (`AUTH_MODE=oidc` or `tailscale`) and same-origin CSRF checks, and is never exposed to shared-task guests.
- **Shared tasks (`/share`)**: A share link is a bearer secret for one task, valid for 30 days and revocable at any time. It travels in the URL fragment, so it reaches neither logs nor the page request, and guests are looked up by its SHA-256 digest. The secret itself is also kept in `app.db` so the owner can copy the same link again: whoever can read that file can use the links in it. Guests never see the owner's label, lists, linked pages or, unless included, notes.
- **MCP server (`/mcp`)**: Authenticates every request with a revocable per-client Bearer token stored as a SHA-256 digest in `app.db` (`mcp_tokens`), managed exclusively by the signed-in owner via `/api/mcp-tokens`. Browser session cookies are never accepted on `/mcp`, and MCP tokens cannot access `/api/*` routes. Each token enforces an explicit `allowPrivate` boundary (off by default): tokens without `allowPrivate` cannot read or link private vault files, `[private]` lines, private internal issues, or private task attachments. `/mcp` enforces `Host` validation, rejects cross-origin `Origin` / `Sec-Fetch-Site` headers, applies `Cache-Control: no-store`, and rate-limits failed auth attempts and per-token calls.
