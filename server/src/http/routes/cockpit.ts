import {
  ActivityQuerySchema,
  CockpitRemoveRequestSchema,
  CockpitWriteRequestSchema,
} from "@brain/shared";

import type { Context, Hono } from "hono";

import type { CockpitOutcome, createCockpitService } from "../../cockpit/service.ts";

import { apiError } from "../errors.ts";

const CODES = { 404: "not-found", 409: "conflict", 422: "invalid", 423: "sync-blocked" } as const;

function respond(context: Context, outcome: CockpitOutcome) {
  return outcome.ok
    ? context.json(outcome.result)
    : context.json(apiError(CODES[outcome.status], outcome.message), outcome.status);
}

export function registerCockpitRoutes(
  app: Hono,
  cockpit: ReturnType<typeof createCockpitService>,
): void {
  app.get("/api/cockpit", async (context) => context.json(await cockpit.read()));

  app.get("/api/activity", async (context) => {
    const query = ActivityQuerySchema.safeParse(context.req.query());

    if (!query.success) return context.json(apiError("bad-request", "Invalid query"), 400);

    return context.json(await cockpit.activity(query.data.days, query.data.private === "1"));
  });

  app.post("/api/cockpit/write", async (context) => {
    const request = CockpitWriteRequestSchema.safeParse(await context.req.json().catch(() => null));

    if (!request.success) return context.json(apiError("bad-request", "Invalid request"), 400);

    return respond(context, await cockpit.write(request.data));
  });

  app.post("/api/cockpit/remove", async (context) => {
    const request = CockpitRemoveRequestSchema.safeParse(
      await context.req.json().catch(() => null),
    );

    if (!request.success) return context.json(apiError("bad-request", "Invalid request"), 400);

    return respond(context, await cockpit.remove(request.data));
  });
}
