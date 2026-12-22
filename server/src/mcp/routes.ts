import { McpTokenCreateInputSchema } from "@brain/shared";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import { RateLimiter } from "../auth/rate-limit.ts";
import { clientAddress, clientNetwork } from "../http/client-ip.ts";
import { apiError } from "../http/errors.ts";
import {
  DEFAULT_MCP_PROTOCOL_VERSION,
  MAX_MCP_BATCH_SIZE,
  createMcpProtocolHandler,
  isSupportedProtocolVersion,
  type McpProtocolVersion,
} from "./protocol.ts";
import type { McpTokenStore } from "./tokens.ts";
import { JsonValueSchema, createMcpToolRegistry, type McpToolsDeps } from "./tools.ts";

export interface McpSecurityEvent {
  event:
    | "mcp-token-created"
    | "mcp-token-revoked"
    | "mcp-token-deleted"
    | "mcp-auth-failed"
    | "mcp-rate-limited";
  ip: string;
  actor?: string | null;
  tokenId?: string;
  name?: string;
  allowPrivate?: boolean;
  readOnly?: boolean;
  expiresAt?: string | null;
  reason?: string;
}

export interface McpEndpointDeps {
  tokens: McpTokenStore;
  tools: McpToolsDeps;
  trustProxy: boolean;
  serverVersion: string;
  /** Security audit log sink (JSON lines; never contains secrets). */
  log?: (event: McpSecurityEvent) => void;
  /** Max failed authentication attempts per minute per client IP. */
  authFailureRateLimit?: number;
  /** Max MCP requests per minute per authenticated token. */
  requestRateLimit?: number;
}

export interface McpOwnerRoutesDeps {
  tokens: McpTokenStore;
  trustProxy: boolean;
  actor?: (context: Context) => string | null;
  log?: (event: McpSecurityEvent) => void;
  createRateLimit?: number;
}

function logSecurityEvent(event: McpSecurityEvent): void {
  console.info(JSON.stringify({ time: new Date().toISOString(), kind: "security", ...event }));
}

function bearerToken(context: Context): string | null {
  const header = context.req.header("Authorization");

  if (!header) return null;

  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());

  return match?.[1] ?? null;
}

function acceptsJson(accept: string | undefined): boolean {
  if (!accept || accept.trim() === "") return true;

  return accept
    .split(",")
    .map((entry) => entry.split(";")[0]?.trim().toLowerCase() ?? "")
    .some((media) => media === "application/json" || media === "*/*" || media === "application/*");
}

function isJsonContentType(contentType: string | undefined): boolean {
  if (!contentType) return false;
  const media = contentType.split(";")[0]?.trim().toLowerCase();

  return media === "application/json";
}

function unauthorized(context: Context, message = "Bearer token required") {
  context.header("WWW-Authenticate", 'Bearer realm="brain-mcp"');
  context.header("Cache-Control", "no-store");

  return context.json(apiError("unauthenticated", message), 401);
}

/**
 * Registers the authenticated Streamable HTTP MCP endpoint at `/mcp`.
 * Always authenticates via per-client Bearer token (never browser cookies).
 */
export function registerMcpEndpoint(app: Hono, deps: McpEndpointDeps): void {
  const log = deps.log ?? logSecurityEvent;
  const authLimiter = new RateLimiter(deps.authFailureRateLimit ?? 30, 60_000);
  const requestLimiter = new RateLimiter(deps.requestRateLimit ?? 120, 60_000);
  // One log line per key and minute: a flood must not push the other events out of the rotating log.
  const limitedLog = new RateLimiter(1, 60_000);
  const registry = createMcpToolRegistry(deps.tools);

  const protocol = createMcpProtocolHandler({
    tools: registry,
    serverVersion: deps.serverVersion,
  });

  function authFailed(context: Context, ip: string, reason: string, message?: string) {
    if (!authLimiter.take(ip)) {
      if (limitedLog.take(`auth:${clientNetwork(ip)}`))
        log({ event: "mcp-rate-limited", ip, reason: "auth-failures" });

      return context.json(apiError("rate-limited", "Too many authentication failures"), 429);
    }

    log({ event: "mcp-auth-failed", ip, reason });

    return unauthorized(context, message);
  }

  function tooManyRequests(context: Context, ip: string, tokenId: string) {
    if (limitedLog.take(`token:${tokenId}`))
      log({ event: "mcp-rate-limited", ip, tokenId, reason: "requests" });

    return context.json(apiError("rate-limited", "Too many MCP requests"), 429);
  }

  app.use(
    "/mcp",
    bodyLimit({
      maxSize: 2 * 1024 * 1024,
      onError: (context) => context.json(apiError("bad-request", "Request body too large"), 413),
    }),
  );

  app.all("/mcp", async (context) => {
    context.header("Cache-Control", "no-store");
    const ip = clientAddress(context, deps.trustProxy);
    const raw = bearerToken(context);

    if (!raw) return authFailed(context, ip, "missing-token");

    const authenticated = deps.tokens.authenticate(raw);

    if (!authenticated)
      return authFailed(context, ip, "invalid-token", "Invalid, expired, or revoked bearer token");

    if (!requestLimiter.take(authenticated.id))
      return tooManyRequests(context, ip, authenticated.id);

    if (context.req.method !== "POST") {
      context.header("Allow", "POST");

      return context.json(
        apiError("bad-request", "Method not allowed; use POST with JSON-RPC 2.0"),
        405,
      );
    }

    if (!isJsonContentType(context.req.header("Content-Type"))) {
      return context.json(apiError("bad-request", "Content-Type must be application/json"), 415);
    }

    if (!acceptsJson(context.req.header("Accept"))) {
      return context.json(
        apiError("bad-request", "Accept header must allow application/json"),
        406,
      );
    }

    const requestedHeaderVersion = context.req.header("MCP-Protocol-Version")?.trim();
    let headerVersion: McpProtocolVersion = DEFAULT_MCP_PROTOCOL_VERSION;

    if (requestedHeaderVersion) {
      if (!isSupportedProtocolVersion(requestedHeaderVersion)) {
        return context.json(
          apiError("bad-request", `Unsupported MCP-Protocol-Version: ${requestedHeaderVersion}`),
          400,
        );
      }

      headerVersion = requestedHeaderVersion;
    }

    let validJson: ReturnType<typeof JsonValueSchema.safeParse>;

    try {
      validJson = JsonValueSchema.safeParse(JSON.parse(await context.req.text()));
    } catch {
      return context.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        },
        400,
      );
    }

    if (!validJson.success) {
      return context.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid JSON-RPC request" },
        },
        400,
      );
    }

    // Weight valid JSON-RPC batches by item count so batching cannot multiply the per-token rate limit.
    if (
      Array.isArray(validJson.data) &&
      validJson.data.length > 1 &&
      validJson.data.length <= MAX_MCP_BATCH_SIZE &&
      !requestLimiter.take(authenticated.id, validJson.data.length - 1)
    )
      return tooManyRequests(context, ip, authenticated.id);

    const result = await protocol.dispatch(
      validJson.data,
      {
        // Without private access, a link to nothing looks like a link to something hidden.
        visibility: { includePrivate: authenticated.allowPrivate, hideUnresolved: true },
        readOnly: authenticated.readOnly,
      },
      headerVersion,
    );

    context.header("MCP-Protocol-Version", result.protocolVersion);

    if (result.body === null) {
      return context.body(null, 202);
    }

    return context.json(result.body, 200);
  });
}

/**
 * Registers owner-only `/api/mcp-tokens` routes for creating, listing, revoking, and deleting
 * per-client MCP bearer tokens from the Brain web UI.
 */
export function registerMcpOwnerRoutes(app: Hono, deps: McpOwnerRoutesDeps): void {
  const log = deps.log ?? logSecurityEvent;
  const limiter = new RateLimiter(deps.createRateLimit ?? 20, 60_000);

  app.get("/api/mcp-tokens", (context) => context.json(deps.tokens.list()));

  app.post("/api/mcp-tokens", async (context) => {
    const ip = clientAddress(context, deps.trustProxy);

    if (!limiter.take(ip)) {
      return context.json(apiError("rate-limited", "Too many token creation requests"), 429);
    }

    const parsed = McpTokenCreateInputSchema.safeParse(await context.req.json().catch(() => null));

    if (!parsed.success) {
      return context.json(apiError("bad-request", "Enter a token name (1-80 characters)"), 400);
    }

    const created = deps.tokens.create(parsed.data);

    log({
      event: "mcp-token-created",
      ip,
      actor: deps.actor?.(context) ?? null,
      tokenId: created.record.id,
      name: created.record.name,
      allowPrivate: created.record.allowPrivate,
      readOnly: created.record.readOnly,
      expiresAt: created.record.expiresAt,
    });

    return context.json(created, 201);
  });

  app.post("/api/mcp-tokens/:id/revoke", (context) => {
    const id = context.req.param("id");

    if (!deps.tokens.revoke(id)) {
      return context.json(apiError("not-found", "Token not found"), 404);
    }

    log({
      event: "mcp-token-revoked",
      ip: clientAddress(context, deps.trustProxy),
      actor: deps.actor?.(context) ?? null,
      tokenId: id,
    });

    return context.json({ ok: true });
  });

  app.post("/api/mcp-tokens/:id/delete", (context) => {
    const id = context.req.param("id");

    if (!deps.tokens.remove(id)) {
      return context.json(apiError("not-found", "Token not found"), 404);
    }

    log({
      event: "mcp-token-deleted",
      ip: clientAddress(context, deps.trustProxy),
      actor: deps.actor?.(context) ?? null,
      tokenId: id,
    });

    return context.json({ ok: true });
  });
}
