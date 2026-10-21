import { basename, isAbsolute, resolve } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { Hono } from "hono";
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
import type { SyncStatusSource } from "../sync/status.ts";
import { access } from "./access.ts";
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
  agentEnabled?: boolean;
  /** Registers further `/api` routes (chat, operations) before the catch-all. */
  register?: (app: Hono) => void;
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
  app.onError((_, c) => c.json(apiError("internal", "Internal server error"), 500));
  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
      },
    }),
  );
  app.use("*", access(config.allowedUser));
  app.use("*", async (c, next) => {
    if (
      !config.allowedUser &&
      !["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.req.url).hostname)
    )
      return c.json(apiError("bad-request", "Untrusted Host"), 403);
    await next();

    return c.res;
  });
  app.use(
    "/api/*",
    bodyLimit({
      maxSize: 2 * 1024 * 1024,
      onError: (c) => c.json(apiError("bad-request", "Request body too large"), 413),
    }),
  );
  app.use("/api/*", async (c, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const origin = c.req.header("Origin");
      const site = c.req.header("Sec-Fetch-Site");
      const expected = new URL(c.req.url);

      if (config.allowedUser && c.req.header("X-Forwarded-Proto") === "https")
        expected.protocol = "https:";

      if (
        (origin && origin !== expected.origin) ||
        (site && !["same-origin", "none"].includes(site))
      )
        return c.json(apiError("bad-request", "Cross-origin request refused"), 403);
    }

    await next();

    return c.res;
  });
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
  app.get("/api/meta", (c) => {
    const v = { includePrivate: c.req.query("private") === "1" };

    return c.json({
      version: index.version,
      vaultName: basename(config.vaultPath),
      today: todayIn(config.timezone, deps.now?.() ?? new Date()),
      timezone: config.timezone,
      collections: index.collections(v),
      notesCount: index.notesCount(v),
      problemCount: index.problems(v).length,
      sync: deps.sync.get(),
      agent: { enabled: deps.agentEnabled ?? false, providers: config.agentProviders },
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

    return c.json(
      await changes(deps, query.data.private === "1", query.data.limit, query.data.path),
    );
  });
  app.get("/api/events", eventsHandler(deps));
  deps.register?.(app);
  app.all("/api/*", (c) => c.json(apiError("not-found", "Route not found"), 404));
  app.all("/api", (c) => c.json(apiError("not-found", "Route not found"), 404));

  if (config.webDist) {
    const root = resolve(config.webDist);
    app.get("*", serveStatic({ root }));
    app.get("*", serveStatic({ path: `${root}/index.html` }));
  }

  app.notFound((c) => c.json(apiError("not-found", "Route not found"), 404));

  return app;
}
