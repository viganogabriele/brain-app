import type { Context, Hono } from "hono";
import { z } from "zod";

import { RateLimiter } from "../../auth/rate-limit.ts";
import type { AuthConfig } from "../../config.ts";
import type { UpdateService } from "../../update/service.ts";
import { clientAddress } from "../client-ip.ts";
import { apiError } from "../errors.ts";

const EmptyObjectSchema = z.object({}).strict();

export interface UpdateRouteDeps {
  service: UpdateService;
  authMode: AuthConfig["mode"];
  trustProxy: boolean;
  /** Identifies the authenticated owner for security audit logs (never a token or secret). */
  actor?: (context: Context) => string | null;
  /** Requests per minute per client IP on `POST /api/update/request`. */
  requestRateLimit?: number;
}

function hasUnexpectedQuery(context: Context): boolean {
  return Object.keys(context.req.query()).some((key) => key !== "private");
}

async function hasUnexpectedBody(context: Context): Promise<boolean> {
  const raw = await context.req.text();

  if (raw.trim() === "") return false;

  try {
    return !EmptyObjectSchema.safeParse(JSON.parse(raw)).success;
  } catch {
    return true;
  }
}

export function registerUpdateRoutes(app: Hono, deps: UpdateRouteDeps): void {
  const limiter = new RateLimiter(deps.requestRateLimit ?? 20, 60_000);

  app.get("/api/update", async (context) => {
    if (hasUnexpectedQuery(context))
      return context.json(apiError("bad-request", "Invalid query"), 400);

    return context.json(await deps.service.getStatus());
  });

  app.post("/api/update/request", async (context) => {
    if (hasUnexpectedQuery(context) || (await hasUnexpectedBody(context))) {
      return context.json(
        apiError("bad-request", "Update request does not accept parameters"),
        400,
      );
    }

    const ip = clientAddress(context, deps.trustProxy);

    if (!limiter.take(ip)) {
      return context.json(apiError("rate-limited", "Too many update requests"), 429);
    }

    const outcome = await deps.service.requestUpdate();

    if (!outcome.ok) {
      return context.json(apiError(outcome.code, outcome.message), outcome.status);
    }

    const actor = deps.actor?.(context) ?? null;

    console.info(
      JSON.stringify({
        time: new Date().toISOString(),
        kind: "security",
        event: "update-requested",
        ip,
        mode: deps.authMode,
        actor,
        outcome: outcome.result.outcome,
        coalesced: outcome.result.coalesced,
        requestId: outcome.result.requestId,
      }),
    );

    return context.json(outcome.result, 202);
  });
}
