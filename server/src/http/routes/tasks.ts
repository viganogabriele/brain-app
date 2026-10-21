import { TaskInputSchema, TaskUpdateSchema } from "@brain/shared";
import type { Hono } from "hono";
import type { TaskStore } from "../../tasks/store.ts";
import type { EventHub } from "../../events/hub.ts";
import { apiError } from "../errors.ts";

export function registerTaskRoutes(app: Hono, store: TaskStore, hub: EventHub) {
  app.get("/api/tasks", (context) => context.json(store.list()));
  app.post("/api/tasks", async (context) => {
    const input = TaskInputSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success)
      return context.json(apiError("bad-request", "Enter a title and a valid date"), 400);
    const task = store.create(input.data);
    hub.publish({ type: "tasks" });

    return context.json(task, 201);
  });
  app.post("/api/tasks/:id", async (context) => {
    const input = TaskUpdateSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success) return context.json(apiError("bad-request", "Invalid task update"), 400);
    const task = store.update(context.req.param("id"), input.data);

    if (task === null) return context.json(apiError("not-found", "Task not found"), 404);

    if (task === "conflict")
      return context.json(
        apiError("conflict", "This task changed elsewhere. Reload before saving."),
        409,
      );
    hub.publish({ type: "tasks" });

    return context.json(task);
  });
}
