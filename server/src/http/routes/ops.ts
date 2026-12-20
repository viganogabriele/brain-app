import {
  CreateItemRequestSchema,
  DocumentRequestSchema,
  SetFieldRequestSchema,
  SetFieldsRequestSchema,
  WriteSourceRequestSchema,
} from "@brain/shared";
import { z } from "zod";

import type { Context, Hono } from "hono";

import type { OpsDeps, OpsResult } from "../../ops/service.ts";

import { createOpsService } from "../../ops/service.ts";
import { apiError } from "../errors.ts";

/** The writer decides what a bad key is (422); the shape check only needs a string. */
const SetFieldBody = SetFieldRequestSchema.extend({ key: z.string().min(1) });

const visibility = (context: Context) => ({
  includePrivate: context.req.query("private") === "1",
});

const malformed = (context: Context) =>
  context.json(apiError("bad-request", "Invalid request"), 400);

async function body<T>(context: Context, schema: z.ZodType<T>): Promise<T | null> {
  const parsed = schema.safeParse(await context.req.json().catch(() => null));

  return parsed.success ? parsed.data : null;
}

function respond(context: Context, outcome: OpsResult) {
  return outcome.ok
    ? context.json(outcome.result)
    : context.json({ error: outcome.error }, outcome.status);
}

export function registerOpsRoutes(app: Hono, deps: OpsDeps): void {
  const ops = createOpsService(deps);

  app.post("/api/ops/set-field", async (context) => {
    const request = await body(context, SetFieldBody);

    return request
      ? respond(context, await ops.setField(request, visibility(context)))
      : malformed(context);
  });
  app.post("/api/ops/set-fields", async (context) => {
    const request = await body(context, SetFieldsRequestSchema);

    return request
      ? respond(context, await ops.setFields(request, visibility(context)))
      : malformed(context);
  });
  app.post("/api/ops/create-document", async (context) => {
    const request = await body(context, DocumentRequestSchema);

    return request
      ? respond(context, await ops.createDocument(request, visibility(context)))
      : malformed(context);
  });
  app.post("/api/ops/create-item", async (context) => {
    const request = await body(context, CreateItemRequestSchema);

    return request
      ? respond(context, await ops.createItem(request, visibility(context)))
      : malformed(context);
  });
  app.post("/api/ops/write-source", async (context) => {
    const request = await body(context, WriteSourceRequestSchema);

    return request
      ? respond(context, await ops.writeSource(request, visibility(context)))
      : malformed(context);
  });
}
