import {
  IssueConvertToTaskInputSchema,
  IssueCreateInputSchema,
  IssueRemoveInputSchema,
  IssueUpdateInputSchema,
} from "@brain/shared";
import type { Context, Hono } from "hono";

import type { IssuesOutcome, IssuesService } from "../../issues/service.ts";
import { apiError } from "../errors.ts";

const CODES = {
  400: "bad-request",
  404: "not-found",
  409: "conflict",
  422: "invalid",
  423: "sync-blocked",
  500: "internal",
} as const;

const visibility = (context: Context) => ({
  includePrivate: context.req.query("private") === "1",
});

function respond<T>(context: Context, outcome: IssuesOutcome<T>, okStatus: 200 | 201 = 200) {
  return outcome.ok
    ? context.json(outcome.data, okStatus)
    : context.json(apiError(CODES[outcome.status], outcome.message), outcome.status);
}

export function registerIssueRoutes(app: Hono, issues: IssuesService): void {
  app.get("/api/issues", async (context) => {
    const projectPath = context.req.query("project") || undefined;

    return context.json(await issues.list(visibility(context), projectPath));
  });

  app.post("/api/issues", async (context) => {
    const input = IssueCreateInputSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success)
      return context.json(apiError("bad-request", "Enter a title and target item"), 400);

    return respond(context, await issues.create(input.data, visibility(context)), 201);
  });

  app.post("/api/issues/:id", async (context) => {
    const input = IssueUpdateInputSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success) return context.json(apiError("bad-request", "Invalid issue update"), 400);

    return respond(
      context,
      await issues.update(context.req.param("id"), input.data, visibility(context)),
    );
  });

  app.post("/api/issues/:id/remove", async (context) => {
    const input = IssueRemoveInputSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success) return context.json(apiError("bad-request", "Invalid issue hash"), 400);

    return respond(
      context,
      await issues.remove(context.req.param("id"), input.data, visibility(context)),
    );
  });

  app.post("/api/issues/:id/convert-to-task", async (context) => {
    const input = IssueConvertToTaskInputSchema.safeParse(
      await context.req.json().catch(() => null),
    );

    if (!input.success)
      return context.json(apiError("bad-request", "Invalid task conversion request"), 400);

    return respond(
      context,
      await issues.convertToTask(context.req.param("id"), input.data, visibility(context)),
      201,
    );
  });
}
