import {
  StudyGoalsSchema,
  StudySessionInputSchema,
  StudySubjectInputSchema,
  StudyTimerUpdateSchema,
} from "@brain/shared";
import type { Context, Hono } from "hono";
import type { z } from "zod";

import type { EventHub } from "../../events/hub.ts";
import type { StudyStore } from "../../study/store.ts";
import { apiError } from "../errors.ts";

async function body<S extends z.ZodType>(context: Context, schema: S) {
  return schema.safeParse(await context.req.json().catch(() => null));
}

const missing = (context: Context, what: string) =>
  context.json(apiError("not-found", `${what} not found`), 404);

export function registerStudyRoutes(app: Hono, store: StudyStore, hub: EventHub) {
  function changed<T extends object>(context: Context, value: T, status: 200 | 201 = 200) {
    hub.publish({ type: "study" });

    return context.json(value, status);
  }

  app.get("/api/study", (context) => context.json(store.state()));

  app.post("/api/study/subjects", async (context) => {
    const input = await body(context, StudySubjectInputSchema);

    if (!input.success) return context.json(apiError("bad-request", "Check the subject"), 400);
    const subject = store.saveSubject(input.data);

    return subject ? changed(context, subject, 201) : missing(context, "Subject");
  });
  app.post("/api/study/subjects/:id", async (context) => {
    const input = await body(context, StudySubjectInputSchema);

    if (!input.success) return context.json(apiError("bad-request", "Check the subject"), 400);
    const subject = store.saveSubject(input.data, context.req.param("id"));

    return subject ? changed(context, subject) : missing(context, "Subject");
  });
  app.post("/api/study/subjects/:id/remove", (context) =>
    store.removeSubject(context.req.param("id"))
      ? changed(context, { removed: true })
      : missing(context, "Subject"),
  );

  app.post("/api/study/sessions", async (context) => {
    const input = await body(context, StudySessionInputSchema);

    if (!input.success) return context.json(apiError("bad-request", "Check the day and time"), 400);
    const session = store.saveSession(input.data);

    return session ? changed(context, session, 201) : missing(context, "Session");
  });
  app.post("/api/study/sessions/:id", async (context) => {
    const input = await body(context, StudySessionInputSchema);

    if (!input.success) return context.json(apiError("bad-request", "Check the day and time"), 400);
    const session = store.saveSession(input.data, context.req.param("id"));

    return session ? changed(context, session) : missing(context, "Session");
  });
  app.post("/api/study/sessions/:id/remove", (context) =>
    store.removeSession(context.req.param("id"))
      ? changed(context, { removed: true })
      : missing(context, "Session"),
  );

  app.post("/api/study/timer", async (context) => {
    const input = await body(context, StudyTimerUpdateSchema);

    if (!input.success) return context.json(apiError("bad-request", "Invalid timer"), 400);
    const clock = store.setTimer(input.data);

    return clock === "conflict"
      ? context.json(apiError("conflict", "The timer changed on another device"), 409)
      : changed(context, clock);
  });

  app.post("/api/study/goals", async (context) => {
    const input = await body(context, StudyGoalsSchema);

    if (!input.success) return context.json(apiError("bad-request", "Invalid goals"), 400);

    return changed(context, store.setGoals(input.data));
  });
}
