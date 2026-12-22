import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import * as client from "openid-client";

import type { OidcConfig } from "../config.ts";
import { clientAddress, clientNetwork, connectionAddress } from "../http/client-ip.ts";
import { isLoopback } from "../http/access.ts";
import { apiError } from "../http/errors.ts";
import {
  isAllowed,
  ProviderUnavailableError,
  SignInRejectedError,
  userFromClaims,
  type OidcProvider,
} from "./oidc.ts";
import { renderAuthPage, type AuthPageKind } from "./pages.ts";
import { RateLimiter } from "./rate-limit.ts";
import type { Session, SessionStore } from "./sessions.ts";

/** Cookie names without their `__Host-` prefix, which hono adds (and checks) through `prefix: "host"`. */
export const SESSION_COOKIE = "brain-session";
const FLOW_COOKIE = "brain-login";

/** The pages behind /auth/*, each with its own limit; every other path under it shares one. */
const AUTH_PATHS = new Set([
  "/auth/login",
  "/auth/callback",
  "/auth/logout",
  "/auth/logged-out",
  "/auth/expired",
]);

/** The page to return to travels in the sign-in cookie, which browsers drop above 4096 bytes. */
const MAX_RETURN_TO = 2000;

/** Takes the cached shell and the settings kept in this browser along with the session. */
const FORGET_DEVICE = '"cache", "storage"';

export interface OidcAuthDeps {
  config: OidcConfig;
  sessions: SessionStore;
  provider: OidcProvider;
  trustProxy: boolean;
  /** Security events (sign-in, denial, sign-out): one JSON line each, never a token. */
  log?: (event: SecurityEvent) => void;
  /** Requests per minute per address on each of the /auth/* pages. */
  authRateLimit?: number;
  /** Requests per minute per address on /auth/callback. */
  callbackRateLimit?: number;
}

export interface SecurityEvent {
  event: "login" | "login-denied" | "login-failed" | "logout" | "rate-limited";
  ip: string;
  sub?: string;
  email?: string;
  reason?: string;
}

function logSecurityEvent(event: SecurityEvent): void {
  console.info(JSON.stringify({ time: new Date().toISOString(), kind: "security", ...event }));
}

/**
 * Where to go after signing in. Only a path on this site: anything else (another origin, `//host`, a
 * backslash trick, the auth routes themselves) falls back to the home page, so the parameter cannot be
 * used as an open redirect.
 */
function hasUnsafeCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);

    if (code < 0x20 || code === 0x5c) return true;
  }

  return false;
}

export function safeReturnTo(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || hasUnsafeCharacter(raw)) return "/";

  try {
    const url = new URL(raw, "https://brain.invalid");

    // Checked on the result too: dot segments can turn `/.//host` into the protocol-relative `//host`.
    if (
      url.origin !== "https://brain.invalid" ||
      url.pathname.startsWith("//") ||
      url.pathname.startsWith("/auth/") ||
      hasUnsafeCharacter(url.pathname)
    )
      return "/";

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

function nonceOf(c: Context): string {
  return c.get("secureHeadersNonce") ?? "";
}

function page(c: Context, kind: AuthPageKind, signInHref = "/auth/login") {
  const { status, html } = renderAuthPage(kind, nonceOf(c), signInHref);
  c.header("Cache-Control", "no-store");

  return c.html(html, status);
}

function wantsPage(c: Context): boolean {
  return (
    c.req.method === "GET" &&
    (c.req.header("Sec-Fetch-Mode") === "navigate" ||
      (c.req.header("Accept") ?? "").includes("text/html"))
  );
}

/** For the event stream: whether the session it was opened with is still live. */
export function sessionGuard(sessions: SessionStore): (c: Context) => () => boolean {
  return (c) => {
    const id = getCookie(c, SESSION_COOKIE, "host");

    return () => (id ? sessions.isLive(id) : false);
  };
}

/** The session behind the request's cookie, or null. */
export function sessionFor(c: Context, sessions: SessionStore): Session | null {
  const id = getCookie(c, SESSION_COOKIE, "host");

  return id ? sessions.get(id) : null;
}

/**
 * OIDC sign-in (Authorization Code + PKCE) and the gate in front of everything else: every route needs a
 * session except `/auth/*` and `GET /api/health` from loopback (the container healthcheck).
 */
export function registerOidcAuth(app: Hono, deps: OidcAuthDeps): void {
  const { config, sessions, provider } = deps;
  const log = deps.log ?? logSecurityEvent;
  const limiter = new RateLimiter(deps.authRateLimit ?? 30, 60_000);
  const callbackLimiter = new RateLimiter(deps.callbackRateLimit ?? 60, 60_000);
  // One log line per key and minute: a flood must not push the other events out of the rotating log.
  const limitedLog = new RateLimiter(1, 60_000);
  const cookieBase = { httpOnly: true, secure: true, sameSite: "Lax", path: "/" } as const;
  const ip = (c: Context) => clientAddress(c, deps.trustProxy);

  app.use("/auth/*", async (c, next) => {
    const path = c.req.path;
    const key = `${clientNetwork(ip(c))}:${AUTH_PATHS.has(path) ? path : "other"}`;

    if (!(path === "/auth/callback" ? callbackLimiter : limiter).take(key)) {
      if (limitedLog.take(key)) log({ event: "rate-limited", ip: ip(c) });

      return wantsPage(c)
        ? page(c, "limited")
        : c.json(apiError("rate-limited", "Too many requests"), 429);
    }

    await next();
    c.header("Cache-Control", "no-store");

    return c.res;
  });

  app.use("*", async (c, next) => {
    const path = c.req.path;

    if (path.startsWith("/auth/")) return next();

    if (c.req.method === "GET" && path === "/api/health" && isLoopback(connectionAddress(c)))
      return next();

    if (sessionFor(c, sessions)) return next();

    const expired = getCookie(c, SESSION_COOKIE, "host") !== undefined;

    if (expired) deleteCookie(c, SESSION_COOKIE, { ...cookieBase, prefix: "host" });

    c.header("Cache-Control", "no-store");

    if (path === "/api" || path.startsWith("/api/"))
      return c.json(
        expired
          ? apiError("session-expired", "Your session has ended; sign in again")
          : apiError("unauthenticated", "Sign in to continue"),
        401,
      );

    if (wantsPage(c)) {
      const url = new URL(c.req.url);
      const login = `/auth/login?returnTo=${encodeURIComponent(safeReturnTo(`${url.pathname}${url.search}`))}`;

      return expired ? page(c, "expired", login) : c.redirect(login, 302);
    }

    return c.text("Unauthorized", 401);
  });

  app.get("/auth/login", async (c) => {
    const requested = safeReturnTo(c.req.query("returnTo"));
    const returnTo = requested.length > MAX_RETURN_TO ? "/" : requested;
    const state = client.randomState();
    const nonce = client.randomNonce();
    const codeVerifier = client.randomPKCECodeVerifier();
    let target: URL;

    try {
      target = await provider.authorizationUrl({ state, nonce, codeVerifier });
    } catch (error) {
      log({
        event: "login-failed",
        ip: ip(c),
        reason: error instanceof Error ? error.message : "discovery",
      });

      return page(c, "unavailable", `/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
    }

    const flow = sessions.sealFlow({ state, nonce, codeVerifier, returnTo });
    setCookie(c, FLOW_COOKIE, flow, { ...cookieBase, maxAge: 600, prefix: "host" });

    return c.redirect(target.href, 302);
  });

  app.get("/auth/callback", async (c) => {
    const state = c.req.query("state");
    const bound = getCookie(c, FLOW_COOKIE, "host");
    deleteCookie(c, FLOW_COOKIE, { ...cookieBase, prefix: "host" });

    const flow = bound ? sessions.openFlow(bound) : null;

    if (!flow) {
      log({ event: "login-failed", ip: ip(c), reason: "unknown or expired sign-in" });

      return page(c, "failed");
    }

    // The state must come back to the browser that started the sign-in (no login CSRF). The cookie is gone
    // after this answer, and the provider accepts a code only once.
    if (state !== flow.state) {
      log({ event: "login-failed", ip: ip(c), reason: "state mismatch" });

      return page(c, "failed");
    }

    const incoming = new URL(c.req.url);
    const callbackUrl = new URL(`/auth/callback${incoming.search}`, config.publicUrl);
    let result;

    try {
      result = await provider.signIn({
        callbackUrl,
        state: flow.state,
        nonce: flow.nonce,
        codeVerifier: flow.codeVerifier,
      });
    } catch (error) {
      if (error instanceof ProviderUnavailableError) {
        log({ event: "login-failed", ip: ip(c), reason: "provider unavailable" });

        return page(c, "unavailable");
      }

      log({
        event: "login-failed",
        ip: ip(c),
        reason: error instanceof SignInRejectedError ? error.message : "rejected",
      });

      return page(c, "failed");
    }

    if (!isAllowed(config, result.claims)) {
      log({ event: "login-denied", ip: ip(c), sub: result.claims.sub, email: result.claims.email });

      return page(c, "denied");
    }

    // A new id on every sign-in: a cookie planted before it (session fixation) is worthless.
    const previous = getCookie(c, SESSION_COOKIE, "host");

    if (previous) sessions.revoke(previous);

    const { id } = sessions.create(userFromClaims(result.claims, config.issuer), result.idToken);
    setCookie(c, SESSION_COOKIE, id, {
      ...cookieBase,
      maxAge: Math.floor(config.sessionAbsoluteMs / 1000),
      prefix: "host",
    });
    log({ event: "login", ip: ip(c), sub: result.claims.sub, email: result.claims.email });

    return c.redirect(flow.returnTo, 302);
  });

  app.post("/auth/logout", async (c) => {
    const id = getCookie(c, SESSION_COOKIE, "host");
    const session = id ? sessions.get(id) : null;

    if (id) sessions.revoke(id);
    deleteCookie(c, SESSION_COOKIE, { ...cookieBase, prefix: "host" });
    c.header("Clear-Site-Data", FORGET_DEVICE);
    log({ event: "logout", ip: ip(c), sub: session?.user.sub });

    const loggedOut = new URL("/auth/logged-out", config.publicUrl);
    const end = await provider.endSessionUrl(session?.idToken ?? null, loggedOut);

    return c.redirect(end?.href ?? "/auth/logged-out", 303);
  });

  app.get("/auth/logged-out", (c) => {
    // Another site can load this address, and its requests arrive without the session cookie (SameSite=Lax):
    // no session does not prove that the browser is signed out. So only the app's own page leading here
    // counts. After a detour through the provider, the logout response has already cleared the browser.
    const isOwnNavigation =
      c.req.header("Sec-Fetch-Site") === "same-origin" &&
      c.req.header("Sec-Fetch-Mode") === "navigate" &&
      c.req.header("Sec-Fetch-Dest") === "document";

    if (isOwnNavigation && !sessionFor(c, sessions)) c.header("Clear-Site-Data", FORGET_DEVICE);

    return page(c, "signed-out");
  });

  app.get("/auth/expired", (c) =>
    page(
      c,
      "expired",
      `/auth/login?returnTo=${encodeURIComponent(safeReturnTo(c.req.query("returnTo")))}`,
    ),
  );

  app.all("/auth/*", (c) => c.json(apiError("not-found", "Route not found"), 404));
}
