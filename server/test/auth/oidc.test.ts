import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ApiErrorSchema } from "@brain/shared";
import type { Hono } from "hono";
import Database from "better-sqlite3";
import { z } from "zod";
import { Events, OAuth2Server, type MutableToken } from "oauth2-mock-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { accessPolicy, createOidcProvider } from "../../src/auth/oidc.ts";
import { safeReturnTo, type SecurityEvent } from "../../src/auth/routes.ts";
import { SessionStore } from "../../src/auth/sessions.ts";
import { loadConfig, runsVaultFile, type Config, type OidcConfig } from "../../src/config.ts";
import { EventHub } from "../../src/events/hub.ts";
import { readLog } from "../../src/git/log.ts";
import { GitQueue } from "../../src/git/queue.ts";
import { createApp } from "../../src/http/app.ts";
import { registerAppRoutes } from "../../src/http/routes/all.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { openTaskStore } from "../../src/tasks/store.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

const PUBLIC = "https://brain.test";
const SECRET = "a-session-secret-that-is-long-enough-for-tests";

interface Harness {
  app: Hono;
  provider: OAuth2Server;
  auth: OidcConfig;
  sessions: SessionStore;
  hub: EventHub;
  data: string;
  events: SecurityEvent[];
  clock: { now: number };
  close: () => Promise<void>;
}

async function harness(
  limits: { authRateLimit?: number; callbackRateLimit?: number } = {
    authRateLimit: 1000,
    callbackRateLimit: 1000,
  },
): Promise<Harness> {
  const provider = new OAuth2Server();
  await provider.issuer.keys.generate("RS256");
  await provider.start(0, "127.0.0.1");

  const vault = await copyExampleVault({ git: true });
  const data = await mkdtemp(join(tmpdir(), "brain-auth-"));

  const loaded = loadConfig({
    VAULT_PATH: vault.root,
    DATA_PATH: data,
    TZ: "UTC",
    HOST: "0.0.0.0",
    AUTH_MODE: "oidc",
    PUBLIC_URL: PUBLIC,
    OIDC_ISSUER_URL: "https://id.test",
    OIDC_CLIENT_ID: "brain",
    OIDC_CLIENT_SECRET: "client-secret",
    OIDC_ALLOWED_SUBJECTS: "johndoe",
    SESSION_SECRET: SECRET,
    // Shorter than the lifetime, so the two limits can be told apart.
    SESSION_IDLE_MINUTES: "720",
    AGENT_PROVIDERS: "",
  });

  if (loaded.auth.mode !== "oidc") throw new Error("expected oidc");

  // The fake provider speaks plain HTTP on a random port; everything else is the production code path.
  const auth = { ...loaded.auth, issuer: new URL(provider.issuer.url ?? "") };
  const config: Config = { ...loaded, auth };
  const clock = { now: Date.now() };

  const sessions = new SessionStore(join(data, "app.db"), {
    secret: SECRET,
    idleMs: auth.sessionIdleMs,
    absoluteMs: auth.sessionAbsoluteMs,
    now: () => clock.now,
  });

  const index = await VaultIndex.open(vault.root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  const hub = new EventHub();
  const queue = new GitQueue({ root: vault.root, author: null, remote: null });
  const tasks = openTaskStore(join(data, "app.db"));

  const events: SecurityEvent[] = [];

  const app = createApp({
    config,
    index,
    hub,
    sync: queue,
    readLog,
    oidc: {
      sessions,
      provider: createOidcProvider(auth, { allowHttp: true }),
      log: (event) => events.push(event),
      ...limits,
    },
    register(routes) {
      registerAppRoutes(routes, {
        config,
        index,
        hub,
        queue,
        tasks,
        isRepository: true,
      });
    },
  });

  return {
    app,
    provider,
    auth,
    sessions,
    hub,
    data,
    events,
    clock,
    async close() {
      await provider.stop();
      sessions.close();
      tasks.close();
      index.close();
      await vault.cleanup();
      await rm(data, { recursive: true, force: true });
    },
  };
}

function from(address: string) {
  return { incoming: { socket: { remoteAddress: address } } };
}

function cookieFrom(response: Response, name: string): string | null {
  for (const header of response.headers.getSetCookie()) {
    const [pair] = header.split(";");

    if (pair?.startsWith(`${name}=`)) return pair.slice(name.length + 1) || null;
  }

  return null;
}

/** Runs the whole browser dance; `tamper` may change the provider's redirect before it comes back. */
async function signIn(
  h: Harness,
  returnTo = "/c/books",
  tamper: (callback: URL) => void = () => {},
): Promise<{ response: Response; session: string | null }> {
  const login = await h.app.request(
    `${PUBLIC}/auth/login?returnTo=${encodeURIComponent(returnTo)}`,
  );

  expect(login.status).toBe(302);

  const flow = cookieFrom(login, "__Host-brain-login");
  const authorize = new URL(login.headers.get("Location") ?? "");

  expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
  expect(authorize.searchParams.get("state")).toBeTruthy();
  expect(authorize.searchParams.get("nonce")).toBeTruthy();
  expect(authorize.searchParams.get("redirect_uri")).toBe(`${PUBLIC}/auth/callback`);

  const consent = await fetch(authorize, { redirect: "manual" });
  const callback = new URL(consent.headers.get("Location") ?? "");
  tamper(callback);

  const response = await h.app.request(`${PUBLIC}${callback.pathname}${callback.search}`, {
    headers: { Cookie: `__Host-brain-login=${flow ?? ""}` },
  });

  return { response, session: cookieFrom(response, "__Host-brain-session") };
}

/** Changes every token the provider signs while `run` executes (access and ID token alike). */
async function withClaims<T>(
  h: Harness,
  change: (payload: MutableToken["payload"]) => void,
  run: () => Promise<T>,
): Promise<T> {
  const listener = (token: MutableToken) => change(token.payload);
  h.provider.service.on(Events.BeforeTokenSigning, listener);

  try {
    return await run();
  } finally {
    h.provider.service.off(Events.BeforeTokenSigning, listener);
  }
}

function withSession(session: string, init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers);
  headers.set("Cookie", `__Host-brain-session=${session}`);

  return { ...init, headers };
}

const arrive = (site: string, mode: string, dest: string) => ({
  headers: { "Sec-Fetch-Site": site, "Sec-Fetch-Mode": mode, "Sec-Fetch-Dest": dest },
});

describe("OIDC sign-in", () => {
  let h: Harness;

  beforeAll(async () => {
    h = await harness();
  });

  afterAll(async () => {
    await h.close();
  });

  it("signs in with PKCE, state and nonce, sets a __Host- cookie and returns to the page", async () => {
    const { response, session } = await signIn(h);

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/c/books");
    expect(session).toBeTruthy();

    const header = response.headers
      .getSetCookie()
      .find((value) => value.startsWith("__Host-brain-session="));

    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/Secure/i);
    expect(header).toMatch(/SameSite=Lax/i);
    expect(header).toMatch(/Path=\//);
    expect(h.events.at(-1)).toMatchObject({ event: "login", sub: "johndoe" });
    expect(JSON.stringify(h.events)).not.toMatch(/eyJ/);

    const meta = await h.app.request(`${PUBLIC}/api/meta`, withSession(session ?? ""));
    expect(meta.status).toBe(200);

    const me = await h.app.request(`${PUBLIC}/api/session`, withSession(session ?? ""));
    const body = await me.text();
    expect(JSON.parse(body)).toMatchObject({ mode: "oidc", user: { name: null } });
    expect(body).not.toMatch(/eyJ|client-secret|session-secret/);
  });

  it("refuses an account outside the allowlist even though the provider signed it in", async () => {
    const { response, session } = await withClaims(
      h,
      (payload) => {
        payload.sub = "mallory";
      },
      () => signIn(h),
    );

    expect(response.status).toBe(403);
    expect(await response.text()).toContain("Access denied");
    expect(session).toBeNull();
    expect(h.events.at(-1)).toMatchObject({ event: "login-denied", sub: "mallory" });
  });

  it("refuses a wrong state", async () => {
    const { response, session } = await signIn(h, "/", (callback) =>
      callback.searchParams.set("state", "forged"),
    );

    expect(response.status).toBe(400);
    expect(session).toBeNull();
  });

  it("refuses a wrong nonce", async () => {
    const { response, session } = await withClaims(
      h,
      (payload) => {
        payload.nonce = "replayed";
      },
      () => signIn(h),
    );

    expect(response.status).toBe(400);
    expect(session).toBeNull();
    expect(h.events.at(-1)).toMatchObject({ event: "login-failed" });
  });

  it("refuses an expired ID token", async () => {
    const now = Math.floor(Date.now() / 1000);

    const { session } = await withClaims(
      h,
      (payload) => {
        payload.iat = now - 7200;
        payload.exp = now - 3600;
      },
      () => signIn(h),
    );

    expect(session).toBeNull();
  });

  it("refuses an ID token whose signature does not match its content", async () => {
    // Same header and signature, different payload: what a forged or tampered token looks like.
    h.provider.service.once(Events.BeforeResponse, (response) => {
      const body = z.object({ id_token: z.string() }).passthrough().safeParse(response.body);

      if (!body.success) return;

      const [header, payload, signature] = body.data.id_token.split(".");

      const claims = z
        .record(z.string(), z.unknown())
        .parse(JSON.parse(Buffer.from(payload ?? "", "base64url").toString()));

      const forged = Buffer.from(JSON.stringify({ ...claims, name: "Forged" })).toString(
        "base64url",
      );

      response.body = { ...body.data, id_token: `${header}.${forged}.${signature}` };
    });

    const { response, session } = await signIn(h);

    expect(session).toBeNull();
    expect(response.status).toBe(400);
  });

  it("follows a key rotation at the provider (the JWKS is fetched again for a new key id)", async () => {
    await h.provider.issuer.keys.generate("RS256");
    // A JWKS fetched less than 30 seconds ago is not fetched again (a guard against floods of unknown
    // key ids); a real rotation happens long after the last fetch.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 60_000);

    try {
      // The fake provider signs with its keys in turn: one of these uses the key the app never saw.
      expect((await signIn(h)).session).toBeTruthy();
      expect((await signIn(h)).session).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a token for another audience or issuer", async () => {
    const audience = await withClaims(
      h,
      (payload) => {
        payload.aud = "someone-else";
      },
      () => signIn(h),
    );

    expect(audience.session).toBeNull();

    const issuer = await withClaims(
      h,
      (payload) => {
        payload.iss = "https://evil.test";
      },
      () => signIn(h),
    );

    expect(issuer.session).toBeNull();
  });

  it("never redirects off-site after sign-in", async () => {
    for (const raw of [
      "//evil.test",
      "https://evil.test/x",
      "/\\evil.test",
      "/auth/logout",
      "javascript:alert(1)",
      // Dot segments that the URL parser folds into a protocol-relative `//host`.
      "/.//evil.test",
      "/..//evil.test",
      "/a/..//evil.test/x",
      "/%2e//evil.test",
      "/./\\evil.test",
    ])
      expect(safeReturnTo(raw)).toBe("/");
    expect(safeReturnTo("/items/notes/a.md?x=1#top")).toBe("/items/notes/a.md?x=1#top");

    const { response } = await signIn(h, "//evil.test/");
    expect(response.headers.get("Location")).toBe("/");
  });

  it("signs out: the session is revoked here and at the provider", async () => {
    const { session } = await signIn(h);

    const logout = await h.app.request(
      `${PUBLIC}/auth/logout`,
      withSession(session ?? "", { method: "POST", headers: { Origin: PUBLIC } }),
    );

    expect(logout.status).toBe(303);
    expect(logout.headers.get("Location")).toContain("/endsession");
    // The ID token went back to the provider as the hint, yet it is not readable in app.db.
    expect(new URL(logout.headers.get("Location") ?? "").searchParams.get("id_token_hint")).toMatch(
      /^eyJ/,
    );
    expect(logout.headers.get("Location")).toContain(
      encodeURIComponent(`${PUBLIC}/auth/logged-out`),
    );
    expect(cookieFrom(logout, "__Host-brain-session")).toBeNull();
    expect(h.events.at(-1)).toMatchObject({ event: "logout", sub: "johndoe" });

    const after = await h.app.request(`${PUBLIC}/api/meta`, withSession(session ?? ""));
    expect(after.status).toBe(401);
  });

  it("ends a session left idle, and one past its lifetime, while the app is open", async () => {
    const { session } = await signIn(h);
    const id = session ?? "";
    const start = h.clock.now;

    h.clock.now = start + 11 * 3_600_000;
    expect((await h.app.request(`${PUBLIC}/api/meta`, withSession(id))).status).toBe(200);

    h.clock.now = start + 24 * 3_600_000;
    const idle = await h.app.request(`${PUBLIC}/api/meta`, withSession(id));
    expect(idle.status).toBe(401);
    expect(ApiErrorSchema.parse(await idle.json()).error.code).toBe("session-expired");

    const page = await h.app.request(
      `${PUBLIC}/tasks`,
      withSession(id, { headers: { Accept: "text/html" } }),
    );

    expect(page.status).toBe(401);
    expect(await page.text()).toContain("Session expired");

    const { session: second } = await signIn(h);

    for (let hour = 0; hour <= 168; hour += 10) {
      h.clock.now = start + 24 * 3_600_000 + hour * 3_600_000;
      await h.app.request(`${PUBLIC}/api/meta`, withSession(second ?? ""));
    }

    expect((await h.app.request(`${PUBLIC}/api/meta`, withSession(second ?? ""))).status).toBe(200);
    h.clock.now = start + (24 + 169) * 3_600_000;
    expect((await h.app.request(`${PUBLIC}/api/meta`, withSession(second ?? ""))).status).toBe(401);
    h.clock.now = Date.now();
  });

  it("rejects cross-origin and unproven writes even with a valid session", async () => {
    const { session } = await signIn(h);

    const post = (headers: Record<string, string>) =>
      h.app.request(
        `${PUBLIC}/api/tasks`,
        withSession(session ?? "", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify({ title: "Probe" }),
        }),
      );

    expect((await post({ Origin: "https://evil.test" })).status).toBe(403);
    expect((await post({ "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await post({})).status).toBe(403);
    expect((await post({ Origin: PUBLIC })).status).not.toBe(403);
  });

  it("closes an open event stream once its session is signed out", async () => {
    const { session } = await signIn(h);
    const stream = await h.app.request(`${PUBLIC}/api/events`, withSession(session ?? ""));
    const reader = stream.body?.getReader();

    expect(stream.status).toBe(200);
    expect(new TextDecoder().decode((await reader?.read())?.value)).toContain("hello");

    await h.app.request(
      `${PUBLIC}/auth/logout`,
      withSession(session ?? "", { method: "POST", headers: { Origin: PUBLIC } }),
    );
    h.hub.publish({ type: "tasks" });

    const next = await reader?.read();
    expect(next?.done).toBe(true);
  });

  it("keeps ID tokens encrypted in app.db", async () => {
    await signIn(h);
    const db = new Database(join(h.data, "app.db"), { readonly: true });

    try {
      const tokens = z
        .array(z.object({ id_token: z.string().nullable() }))
        .parse(db.prepare("SELECT id_token FROM auth_sessions").all());

      expect(tokens.length).toBeGreaterThan(0);

      // The ciphertext is random base64url, so "eyJ" can occur inside it by chance: only a value
      // that starts like a JWT would be a token left in the clear.
      for (const { id_token } of tokens) {
        expect(id_token).toMatch(/^v1\./);
        expect(id_token).not.toMatch(/(^|\.)eyJ[\w-]*\.eyJ/);
      }
    } finally {
      db.close();
    }
  });

  it("keeps a pending sign-in only in the browser's cookie, sealed, for ten minutes", async () => {
    const start = async () => {
      const login = await h.app.request(`${PUBLIC}/auth/login?returnTo=/c/books`);
      const authorize = new URL(login.headers.get("Location") ?? "");
      const consent = await fetch(authorize, { redirect: "manual" });
      const callback = new URL(consent.headers.get("Location") ?? "");

      return {
        cookie: cookieFrom(login, "__Host-brain-login") ?? "",
        state: authorize.searchParams.get("state") ?? "",
        answer: `${PUBLIC}${callback.pathname}${callback.search}`,
      };
    };

    const finish = (answer: string, cookie: string) =>
      h.app.request(answer, { headers: { Cookie: `__Host-brain-login=${cookie}` } });

    const db = new Database(join(h.data, "app.db"), { readonly: true });

    try {
      expect(
        db.prepare("SELECT name FROM sqlite_master WHERE name = 'auth_login_flows'").get(),
      ).toBeUndefined();
    } finally {
      db.close();
    }

    const first = await start();
    expect(first.cookie).toMatch(/^v1\./);
    expect(first.cookie).not.toContain(first.state);
    // The state in the clear, which used to be the cookie, proves nothing any more.
    expect((await finish(first.answer, first.state)).status).toBe(400);

    const damaged = first.cookie.replace(/.$/, (last) => (last === "A" ? "Q" : "A"));
    expect((await finish(first.answer, damaged)).status).toBe(400);

    // Another browser's sign-in does not complete with this one's cookie.
    expect((await finish((await start()).answer, first.cookie)).status).toBe(400);
    expect(h.events.at(-1)).toMatchObject({ event: "login-failed", reason: "state mismatch" });

    const done = await finish(first.answer, first.cookie);
    expect(done.headers.get("Location")).toBe("/c/books");
    expect(done.headers.getSetCookie().join()).toMatch(/__Host-brain-login=;[^,]*Max-Age=0/);

    const late = await start();
    h.clock.now += 11 * 60_000;

    try {
      expect((await finish(late.answer, late.cookie)).status).toBe(400);
    } finally {
      h.clock.now = Date.now();
    }
  });

  it("keeps the sign-in cookie small enough for browsers whatever the page to return to", async () => {
    const login = await h.app.request(`${PUBLIC}/auth/login?returnTo=/${"a".repeat(8000)}`);

    expect(login.headers.getSetCookie().join().length).toBeLessThan(4096);
  });

  it("does not show the owner's name before sign-in", async () => {
    const page = await (await h.app.request(`${PUBLIC}/auth/logged-out`)).text();

    expect(page).toContain("<title>Signed out · Brain</title>");
    expect(page).not.toContain("Ada");
  });

  it("clears the cached app from a browser that signed out, never from one still signed in", async () => {
    const { session } = await signIn(h);

    const own = arrive("same-origin", "navigate", "document");

    const signedIn = await h.app.request(
      `${PUBLIC}/auth/logged-out`,
      withSession(session ?? "", own),
    );

    expect(signedIn.headers.get("Clear-Site-Data")).toBeNull();

    const logout = await h.app.request(
      `${PUBLIC}/auth/logout`,
      withSession(session ?? "", { method: "POST", headers: { Origin: PUBLIC } }),
    );

    expect(logout.headers.get("Clear-Site-Data")).toBe('"cache", "storage"');

    const page = await h.app.request(`${PUBLIC}/auth/logged-out`, own);
    expect(page.headers.get("Clear-Site-Data")).toBe('"cache", "storage"');

    // An image or a link on another site: the browser is signed in, but its cookie did not come along.
    for (const request of [
      arrive("cross-site", "no-cors", "image"),
      arrive("cross-site", "navigate", "document"),
      arrive("same-origin", "navigate", "iframe"),
      arrive("same-origin", "no-cors", "image"),
      {},
    ]) {
      const foreign = await h.app.request(`${PUBLIC}/auth/logged-out`, request);
      expect(foreign.status).toBe(200);
      expect(foreign.headers.get("Clear-Site-Data")).toBeNull();
    }
  });

  it("ends every session when the allowlist changes, and only then", async () => {
    h.sessions.applyPolicy(accessPolicy({ ...h.auth, allowedSubjects: ["johndoe", "ada"] }));
    const { session } = await signIn(h);
    const id = session ?? "";

    expect(
      h.sessions.applyPolicy(accessPolicy({ ...h.auth, allowedSubjects: ["ada", "johndoe"] })),
    ).toBe(false);
    expect(h.sessions.isLive(id)).toBe(true);

    expect(h.sessions.applyPolicy(accessPolicy({ ...h.auth, allowedSubjects: ["ada"] }))).toBe(
      true,
    );
    expect(h.sessions.isLive(id)).toBe(false);
  });

  it("ignores a forged Tailscale-User-Login header", async () => {
    const response = await h.app.request(`${PUBLIC}/api/meta`, {
      headers: { "Tailscale-User-Login": "johndoe" },
    });

    expect(response.status).toBe(401);
  });

  it("refuses a Host that is not PUBLIC_URL's", async () => {
    const { session } = await signIn(h);

    expect(
      (await h.app.request("https://other.test/api/meta", withSession(session ?? ""))).status,
    ).toBe(403);
  });

  it("answers 401 or a sign-in redirect on every registered route without a session", async () => {
    const routes = h.app.routes.filter(
      (route) => route.method !== "ALL" || route.path.startsWith("/api"),
    );

    const checked = new Set<string>();

    for (const route of routes) {
      if (route.path === "/*" || route.path === "*") continue;

      const path = route.path
        .replace(/:([A-Za-z]+)\{[^}]*\}/g, "x/y.md")
        .replace(/:([A-Za-z]+)/g, "x")
        .replace("*", "x");

      const method = route.method === "ALL" ? "GET" : route.method;
      const key = `${method} ${path}`;

      if (checked.has(key)) continue;
      checked.add(key);

      const response = await h.app.request(`${PUBLIC}${path}`, {
        method,
        headers: { Origin: PUBLIC, Accept: "text/html", "Content-Type": "application/json" },
        body: ["GET", "HEAD"].includes(method) ? undefined : "{}",
      });

      if (path.startsWith("/auth/")) continue;

      const location = response.headers.get("Location") ?? "";

      const refused =
        response.status === 401 || (response.status === 302 && location.startsWith("/auth/login"));

      expect(refused, `${key} answered ${response.status}`).toBe(true);
    }

    expect([...checked]).toEqual(
      expect.arrayContaining([
        "GET /api/meta",
        "GET /api/events",
        "POST /api/ops/undo",
        "POST /api/cockpit/write",
        "GET /api/tasks",
      ]),
    );
    expect([...checked].some((key) => /\/api\/(chat|threads|runs)\b/.test(key))).toBe(false);

    // Pages and assets of the built app are behind the same gate.
    for (const path of ["/", "/tasks", "/assets/index.js", "/sw.js", "/manifest.webmanifest"]) {
      const response = await h.app.request(`${PUBLIC}${path}`, {
        headers: { Accept: "text/html" },
      });

      expect([302, 401]).toContain(response.status);
    }

    const api = await h.app.request(`${PUBLIC}/api/meta`);
    expect(ApiErrorSchema.parse(await api.json()).error.code).toBe("unauthenticated");
  });

  it("never sends a secret in any API response", async () => {
    const { session } = await signIn(h);
    const secrets = [SECRET, "client-secret", session ?? "never"];

    for (const route of h.app.routes) {
      if (route.method !== "GET" || !route.path.startsWith("/api/") || route.path === "/api/events")
        continue;

      const path = route.path
        .replace(/:([A-Za-z]+)\{[^}]*\}/g, "notes/about.md")
        .replace(/:([A-Za-z]+)/g, "books");

      const body = await (
        await h.app.request(`${PUBLIC}${path}`, withSession(session ?? ""))
      ).text();

      for (const secret of secrets) expect(body, path).not.toContain(secret);
      expect(body, path).not.toMatch(/eyJhbGci/);
    }
  });

  it("lets the container healthcheck through from loopback only", async () => {
    const loopback = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
    const remote = { incoming: { socket: { remoteAddress: "203.0.113.9" } } };

    expect((await h.app.request("http://127.0.0.1:3000/api/health", {}, loopback)).status).toBe(
      200,
    );
    expect((await h.app.request(`${PUBLIC}/api/health`, {}, remote)).status).toBe(401);
  });

  it("rate-limits /auth/* per address and logs it once per minute", async () => {
    const strict = await harness({ authRateLimit: 5, callbackRateLimit: 3 });

    const statuses = async (attempts: number, path: (attempt: number) => string) => {
      const answers: number[] = [];

      for (let attempt = 0; attempt < attempts; attempt += 1)
        answers.push((await strict.app.request(`${PUBLIC}${path(attempt)}`)).status);

      return answers;
    };

    const limited = () => strict.events.filter((event) => event.event === "rate-limited").length;

    try {
      expect(await statuses(8, () => "/auth/logged-out")).toEqual([
        ...Array.from({ length: 5 }, () => 200),
        ...Array.from({ length: 3 }, () => 429),
      ]);
      expect(limited()).toBe(1);

      // Paths that do not exist share one limit, so inventing them is no way around it.
      expect(await statuses(8, (attempt) => `/auth/x${attempt}`)).toEqual([
        ...Array.from({ length: 5 }, () => 404),
        ...Array.from({ length: 3 }, () => 429),
      ]);
      expect(limited()).toBe(2);

      expect(await statuses(5, () => "/auth/callback")).toEqual([400, 400, 400, 429, 429]);
      expect(limited()).toBe(3);
    } finally {
      await strict.close();
    }
  });

  it("does not let other addresses use up the owner's sign-in", async () => {
    const strict = await harness({});

    try {
      for (let attempt = 0; attempt < 200; attempt += 1)
        await strict.app.request(`${PUBLIC}/auth/login`, {}, from(`203.0.113.${attempt}`));

      expect(
        (await strict.app.request(`${PUBLIC}/auth/login`, {}, from("198.51.100.7"))).status,
      ).toBe(302);
    } finally {
      await strict.close();
    }
  });
});

describe("configuration", () => {
  const base = { VAULT_PATH: "/tmp", HOST: "0.0.0.0" };

  it("refuses to start without authentication on a non-loopback address", () => {
    expect(() => loadConfig({ ...base, AUTH_MODE: "none" })).toThrow("not a loopback address");
    expect(loadConfig({ VAULT_PATH: "/tmp", AUTH_MODE: "none" }).auth.mode).toBe("none");
  });

  it("explains every missing or unsafe OIDC setting at once", () => {
    let message = "";

    try {
      loadConfig({
        ...base,
        AUTH_MODE: "oidc",
        PUBLIC_URL: "http://brain.test",
        SESSION_SECRET: "short",
      });
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }

    expect(message).toContain("PUBLIC_URL must be an https:// URL");
    expect(message).toContain("OIDC_ISSUER_URL is required");
    expect(message).toContain("OIDC_CLIENT_ID is required");
    expect(message).toContain("SESSION_SECRET must be at least 32 characters");
    expect(message).toContain("OIDC_ALLOWED_SUBJECTS");
  });

  it("refuses the Tailscale mode behind a trusted proxy, where the header could be forged", () => {
    expect(() =>
      loadConfig({ ...base, ALLOWED_USER: "ada@example.test", TRUST_PROXY: "true" }),
    ).toThrow("cannot be used with TRUST_PROXY=true");
  });

  it("needs the public address in Tailscale mode, to check the Host against it", () => {
    expect(() => loadConfig({ ...base, ALLOWED_USER: "ada@example.test" })).toThrow(
      "PUBLIC_URL is required with AUTH_MODE=tailscale",
    );

    const config = loadConfig({
      ...base,
      ALLOWED_USER: "ada@example.test",
      PUBLIC_URL: "https://brain.tail1234.ts.net",
    });

    expect(config.auth).toEqual({ mode: "tailscale", allowedUser: "ada@example.test" });
    expect(config.publicUrl?.host).toBe("brain.tail1234.ts.net");
  });

  it("refuses to run without sign-in when the settings describe a published server", () => {
    const local = { VAULT_PATH: "/tmp" };

    for (const published of [
      { PUBLIC_URL: "https://brain.test" },
      { TRUST_PROXY: "true" },
      { OIDC_CLIENT_SECRET: "client-secret" },
      { OIDC_ISSUER_URL: "https://id.test", AUTH_MODE: "none" },
    ])
      expect(() => loadConfig({ ...local, ...published })).toThrow("set AUTH_MODE=oidc");

    for (const url of ["https://localhost:3000", "https://127.0.0.1", "https://[::1]:3000"])
      expect(loadConfig({ ...local, PUBLIC_URL: url }).auth.mode).toBe("none");
    expect(loadConfig({ ...local, OIDC_CLIENT_ID: "", TRUST_PROXY: "false" }).auth.mode).toBe(
      "none",
    );
  });

  it("refuses data directories inside the vault, which is committed and pushed", async () => {
    const root = await mkdtemp(join(tmpdir(), "brain-config-"));
    const vault = join(root, "vault");
    await mkdir(vault);
    await symlink(vault, join(root, "link"));

    try {
      for (const data of [vault, join(vault, "data"), join(root, "link", "new", "data")])
        expect(() => loadConfig({ VAULT_PATH: vault, DATA_PATH: data })).toThrow(
          "DATA_PATH must be outside VAULT_PATH",
        );
      expect(() =>
        loadConfig({
          VAULT_PATH: vault,
          DATA_PATH: root,
          UPDATER_STATUS_DIR: join(vault, "status"),
          UPDATER_REQUEST_DIR: join(root, "requests"),
        }),
      ).toThrow("UPDATER_STATUS_DIR must be outside VAULT_PATH");

      // The vault inside the data directory (the demo) and a sibling with the same prefix are fine.
      for (const data of [root, `${vault}-data`])
        expect(loadConfig({ VAULT_PATH: vault, DATA_PATH: data }).dataPath).toBe(data);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("refuses credentials in a repository URL without repeating them", () => {
    for (const name of ["VAULT_REPO", "GIT_REMOTE"])
      for (const url of [
        "https://someone:hunter2@github.com/you/vault.git",
        "HTTPS://hunter2@github.com/you/vault.git",
        "http://hunter2@git.example.test/vault.git",
      ]) {
        let message = "";

        try {
          loadConfig({ VAULT_PATH: "/tmp", [name]: url });
        } catch (error) {
          message = error instanceof Error ? error.message : "";
        }

        expect(message).toContain(`${name} must not contain`);
        expect(message).not.toContain("hunter2");
      }

    for (const url of [
      "git@github.com:you/vault.git",
      "ssh://git@github.com/you/vault.git",
      "https://github.com/you/vault@home.git",
    ])
      expect(loadConfig({ VAULT_PATH: "/tmp", VAULT_REPO: url }).vaultRepo).toBe(url);
  });

  it("refuses a repository address that git may not use, without repeating it", () => {
    for (const name of ["VAULT_REPO", "GIT_REMOTE"])
      for (const url of [
        "http://git.example.test/vault.git",
        "git://git.example.test/vault.git",
        "HTTPS://git.example.test/vault.git",
        "ext::sh -c true git.example.test",
      ]) {
        let message = "";

        try {
          loadConfig({ VAULT_PATH: "/tmp", [name]: url });
        } catch (error) {
          message = error instanceof Error ? error.message : "";
        }

        expect(message, url).toContain(`${name} must start with ssh://, https:// or file://`);
        expect(message).not.toContain("example.test");
      }

    for (const url of [
      "git.example.test:you/vault.git",
      "file:///srv/vault.git",
      "/srv/vault.git",
      "origin",
    ])
      expect(loadConfig({ VAULT_PATH: "/tmp", GIT_REMOTE: url }).gitRemote).toBe(url);
  });

  it("recognises a check command that runs a file from the vault", async () => {
    const vault = await copyExampleVault();
    await writeFile(join(vault.root, "check.py"), "");

    try {
      for (const command of [
        "python3 tools/check.py",
        "python3 check.py",
        `node --import=${vault.root}/hook.mjs /srv/check.mjs`,
        "cd /srv && sh -c './check.sh'",
      ])
        expect(runsVaultFile(command, vault.root), command).toBe(true);

      for (const command of [
        "/usr/bin/python3 /srv/check.py",
        "brain-check --strict .",
        "python3 ../check.py",
        `/srv/check ${vault.root}`,
      ])
        expect(runsVaultFile(command, vault.root), command).toBe(false);
    } finally {
      await vault.cleanup();
    }
  });
});
