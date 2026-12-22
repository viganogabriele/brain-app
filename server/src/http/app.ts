import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, resolve } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { compress } from "hono/compress";
import { bodyLimit } from "hono/body-limit";
import { NONCE, secureHeaders } from "hono/secure-headers";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  AgendaQuerySchema,
  ChangesQuerySchema,
  PrivateQuerySchema,
  SearchQuerySchema,
  todayIn,
} from "@brain/shared";
import type { Config } from "../config.ts";
import type { VaultIndex } from "../index/vault-index.ts";
import type { EventHub } from "../events/hub.ts";
import type { readLog } from "../git/log.ts";
import { visibleSyncStatus, type SyncStatusSource } from "../sync/status.ts";
import { access, isLoopback } from "./access.ts";
import { connectionAddress } from "./client-ip.ts";
import { escapeHtml } from "../auth/pages.ts";
import { readAppName } from "../cockpit/app-name.ts";
import { registerOidcAuth, sessionFor, sessionGuard, type OidcAuthDeps } from "../auth/routes.ts";
import { apiError } from "./errors.ts";
import { health } from "./routes/health.ts";
import { changes } from "./routes/changes.ts";
import { eventsHandler } from "./sse.ts";

export interface AppDeps {
  config: Config;
  index: VaultIndex;
  hub: EventHub;
  sync: SyncStatusSource;
  readLog: typeof readLog;
  now?: () => Date;
  /** Registers further `/api` routes (operations) before the catch-all. */
  register?: (app: Hono) => void;
  guestRoutes?: (app: Hono) => void;
  /** Registers the Bearer-token authenticated `/mcp` endpoint before browser session gates. */
  mcpRoutes?: (app: Hono) => void;
  /** Required with AUTH_MODE=oidc: the session store and the provider client. */
  oidc?: Omit<OidcAuthDeps, "config" | "trustProxy" | "appName">;
}

const LOOPBACK_NAMES = ["localhost", "127.0.0.1", "[::1]"];

/**
 * The SPA's index.html with a fresh CSP nonce on its inline boot style and in a meta tag the app reads
 * (libraries that add `<style>` elements at runtime get it too), so `style-src` needs no 'unsafe-inline'.
 */
function indexPage(template: string, nonce: string, appName: string): string {
  const name = escapeHtml(appName);

  return template
    .replace(/<title>[^<]*<\/title>/, () => `<title>${name}</title>`)
    .replace(
      /(<meta name="apple-mobile-web-app-title" content=")[^"]*/,
      (_, opening: string) => opening + name,
    )
    .replaceAll("<style>", `<style nonce="${nonce}">`)
    .replace("<head>", `<head>\n    <meta name="csp-nonce" content="${nonce}" />`);
}

function itemPath(raw: string): string | null {
  try {
    const path = raw
      .split("/")
      .map((segment) => decodeURIComponent(segment))
      .join("/");

    if (
      isAbsolute(path) ||
      path.includes("\\") ||
      path.includes("\0") ||
      path.split("/").includes("..")
    )
      return null;

    return path;
  } catch {
    return null;
  }
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  const { index, config } = deps;
  const appName = () => readAppName(config.vaultPath, config.gitAuthor?.name ?? null);
  app.onError((error, c) => {
    console.error("Unhandled request error", { method: c.req.method, path: c.req.path }, error);

    return c.json(apiError("internal", "Internal server error"), 500);
  });
  const publicUrl = config.publicUrl;
  const auth = config.auth;
  const providerOrigin = auth.mode === "oidc" ? auth.issuer.origin : null;

  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", NONCE],
        imgSrc: ["'self'", "data:", ...(providerOrigin ? [providerOrigin] : [])],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'", "blob:"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'", ...(providerOrigin ? [providerOrigin] : [])],
      },
      // HSTS only where the app is known to be served over HTTPS (never on localhost or a tailnet IP).
      strictTransportSecurity:
        publicUrl?.protocol === "https:" ? "max-age=31536000; includeSubDomains" : false,
      // same-origin, not no-referrer: with no-referrer, browsers send `Origin: null` when a form is submitted (Sign
      // out), which the CSRF check must refuse. Nothing is sent to other sites either way.
      referrerPolicy: "same-origin",
      crossOriginOpenerPolicy: "same-origin",
      crossOriginResourcePolicy: "same-origin",
      permissionsPolicy: {
        camera: [],
        geolocation: [],
        microphone: ["self"],
        payment: [],
        usb: [],
        serial: [],
      },
    }),
  );

  // Vault data and authentication responses must stay out of HTTP caches, including errors.
  for (const path of ["/api/*", "/auth/*", "/mcp"])
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "no-store");
    });

  // Host check: requests must name this app, not whatever hostname happens to point at the server
  // (DNS rebinding). Tailscale Serve already guarantees it in tailscale mode.
  if (auth.mode !== "tailscale")
    app.use("*", async (c, next) => {
      const host = new URL(c.req.url).host;
      const hostname = new URL(c.req.url).hostname;

      const healthcheck =
        c.req.method === "GET" && c.req.path === "/api/health" && isLoopback(connectionAddress(c));

      const allowed =
        auth.mode === "oidc"
          ? host === publicUrl?.host || healthcheck
          : LOOPBACK_NAMES.includes(hostname) || host === publicUrl?.host;

      if (!allowed) return c.json(apiError("bad-request", "Untrusted Host"), 403);
      await next();

      return c.res;
    });

  // Cross-site request forgery: a state-changing request must come from this app's own pages, on top of
  // SameSite cookies. With a known public URL, its origin is the only one accepted.
  app.use("*", async (c, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const origin = c.req.header("Origin");
      const site = c.req.header("Sec-Fetch-Site");
      const expected = publicUrl ? new URL(publicUrl) : new URL(c.req.url);

      // Tailscale Serve (the only way in, in tailscale mode) and a trusted proxy terminate HTTPS and
      // forward plain HTTP: the browser's Origin then says https.
      const behindProxy = config.trustProxy || auth.mode === "tailscale";

      if (!publicUrl && behindProxy && c.req.header("X-Forwarded-Proto") === "https")
        expected.protocol = "https:";

      const sameSite = site === undefined || ["same-origin", "none"].includes(site);
      const sameOrigin = origin === undefined ? sameSite : origin === expected.origin;
      // With sign-in, a request that proves nothing about where it came from is refused too,
      // except on `/mcp` which never accepts cookies (Bearer token auth only) and is called by
      // non-browser MCP clients that do not send Origin or Sec-Fetch-Site headers.
      const isMcpEndpoint = c.req.path === "/mcp";

      const proven =
        auth.mode !== "oidc" || isMcpEndpoint || origin !== undefined || site === "same-origin";

      if (!sameOrigin || !sameSite || !proven)
        return c.json(apiError("bad-request", "Cross-origin request refused"), 403);
    }

    await next();

    return c.res;
  });

  deps.guestRoutes?.(app);
  deps.mcpRoutes?.(app);

  if (auth.mode === "tailscale") app.use("*", access(auth.allowedUser));

  if (auth.mode === "oidc") {
    if (!deps.oidc) throw new Error("AUTH_MODE=oidc needs a session store and a provider");
    registerOidcAuth(app, {
      ...deps.oidc,
      config: auth,
      trustProxy: config.trustProxy,
      appName,
    });
  }

  // Text shrinks to about a quarter on the way to a phone. Event streams are never compressed.
  app.use("/api/*", compress());
  app.use("/assets/*", compress());
  app.use(
    "/api/*",
    bodyLimit({
      maxSize: 2 * 1024 * 1024,
      onError: (c) => c.json(apiError("bad-request", "Request body too large"), 413),
    }),
  );
  app.get(
    "/api/health",
    health(() => index.version),
  );
  app.use("/api/*", async (c, next) => {
    if (!PrivateQuerySchema.safeParse(c.req.query()).success)
      return c.json(apiError("bad-request", "Invalid query"), 400);
    await next();

    return c.res;
  });
  app.get("/api/session", (c) => {
    const session = auth.mode === "oidc" && deps.oidc ? sessionFor(c, deps.oidc.sessions) : null;

    c.header("Cache-Control", "no-store");

    return c.json({
      mode: auth.mode,
      user: session
        ? { name: session.user.name, email: session.user.email, picture: session.user.picture }
        : null,
      expiresAt: session
        ? new Date(Math.min(session.expiresAt, session.idleExpiresAt)).toISOString()
        : null,
    });
  });
  app.get("/api/meta", (c) => {
    const v = { includePrivate: c.req.query("private") === "1" };

    return c.json({
      version: index.version,
      vaultName: basename(config.vaultPath),
      today: todayIn(config.timezone, deps.now?.() ?? new Date()),
      timezone: config.timezone,
      collections: index.collections(v).map((collection) => ({
        ...collection,
        hiddenCount: index.hiddenCount(v, collection.name),
      })),
      notesCount: index.notesCount(v),
      hiddenCount: index.hiddenCount(v),
      problemCount: index.problems(v).length,
      sync: visibleSyncStatus(
        deps.sync.get(),
        (path) => index.isPrivatePath(path),
        v.includePrivate,
      ),
    });
  });
  app.get("/api/collections/:name/items", (c) => {
    const items = index.items(c.req.param("name"), {
      includePrivate: c.req.query("private") === "1",
    });

    return items === null
      ? c.json(apiError("not-found", "Collection not found"), 404)
      : c.json(items);
  });
  app.get("/api/notes", (c) =>
    c.json(index.notes({ includePrivate: c.req.query("private") === "1" })),
  );
  app.get("/api/delegations", (c) =>
    c.json(index.delegations({ includePrivate: c.req.query("private") === "1" })),
  );
  app.get("/api/items/:path{.+}", async (c) => {
    const path = itemPath(new URL(c.req.url).pathname.slice("/api/items/".length));
    const includePrivate = c.req.query("private") === "1";
    const item = path === null ? null : index.item(path, { includePrivate });

    if (!item) return c.json(apiError("not-found", "Item not found"), 404);

    return c.json({ ...item, history: await changes(deps, includePrivate, 20, item.path) });
  });
  app.get("/api/today", async (c) => {
    const includePrivate = c.req.query("private") === "1";

    return c.json({
      ...index.today({ includePrivate }),
      recent: await changes(deps, includePrivate, 10),
    });
  });
  app.get("/api/agenda", (c) => {
    const query = AgendaQuerySchema.safeParse(c.req.query());

    if (!query.success) return c.json(apiError("bad-request", "Invalid query"), 400);

    return c.json(
      index.agenda(query.data.from, query.data.to, { includePrivate: query.data.private === "1" }),
    );
  });
  app.get("/api/link-targets", (c) =>
    c.json(index.graphNodes({ includePrivate: c.req.query("private") === "1" })),
  );
  app.get("/api/graph", (c) =>
    c.json(index.graph({ includePrivate: c.req.query("private") === "1" })),
  );
  app.get("/api/search", (c) => {
    const query = SearchQuerySchema.safeParse(c.req.query());

    if (!query.success) return c.json(apiError("bad-request", "Invalid query"), 400);

    return c.json(
      index.search(query.data.q, query.data.limit, { includePrivate: query.data.private === "1" }),
    );
  });
  app.get("/api/problems", (c) =>
    c.json(index.problems({ includePrivate: c.req.query("private") === "1" })),
  );
  app.get("/api/changes", async (c) => {
    const query = ChangesQuerySchema.safeParse(c.req.query());

    if (!query.success) return c.json(apiError("bad-request", "Invalid query"), 400);

    const path = query.data.path === undefined ? undefined : itemPath(query.data.path);

    if (path === null) return c.json(apiError("bad-request", "Invalid path"), 400);

    return c.json(await changes(deps, query.data.private === "1", query.data.limit, path));
  });
  app.get(
    "/api/events",
    eventsHandler({
      hub: deps.hub,
      index,
      trustProxy: config.trustProxy,
      streamGuard: auth.mode === "oidc" && deps.oidc ? sessionGuard(deps.oidc.sessions) : undefined,
    }),
  );
  deps.register?.(app);
  app.all("/api/*", (c) => c.json(apiError("not-found", "Route not found"), 404));
  app.all("/api", (c) => c.json(apiError("not-found", "Route not found"), 404));

  if (config.webDist) {
    const root = resolve(config.webDist);
    const template = readFileSync(join(root, "index.html"), "utf8");

    const shell = async (c: Context) => {
      c.header("Cache-Control", "no-store");

      return c.html(indexPage(template, c.get("secureHeadersNonce") ?? "", await appName()));
    };

    app.get("/manifest.webmanifest", async (c) => {
      const source = await readFile(join(root, "manifest.webmanifest"), "utf8");
      const manifest = z.looseObject({}).parse(JSON.parse(source));
      const name = await appName();

      c.header("Cache-Control", "no-cache");

      return c.body(JSON.stringify({ ...manifest, name, short_name: name }), 200, {
        "Content-Type": "application/manifest+json",
      });
    });

    app.get("/", shell);
    app.get("/index.html", shell);
    app.use("/assets/*", async (c, next) => {
      await next();

      // Hashed file names: safe to keep for a year, in this browser only (they sit behind sign-in).
      if (c.res.ok) c.header("Cache-Control", "private, max-age=31536000, immutable");

      return c.res;
    });
    app.get("*", serveStatic({ root }));
    app.get("/assets/*", (c) => {
      c.header("Cache-Control", "no-store");

      return c.notFound();
    });
    app.get("*", shell);
  }

  app.notFound((c) => c.json(apiError("not-found", "Route not found"), 404));

  return app;
}
