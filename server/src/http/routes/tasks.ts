import {
  TaskInputSchema,
  TaskListInputSchema,
  TaskShareInputSchema,
  TaskUpdateSchema,
} from "@brain/shared";
import type { Hono } from "hono";
import type { TaskStore } from "../../tasks/store.ts";
import type { EventHub } from "../../events/hub.ts";
import { apiError } from "../errors.ts";

export function registerTaskRoutes(app: Hono, store: TaskStore, hub: EventHub) {
  app.get("/api/task-lists", (context) => context.json(store.lists()));
  app.post("/api/task-lists", async (context) => {
    const input = TaskListInputSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success) return context.json(apiError("bad-request", "Enter a list name"), 400);
    const list = store.saveList(input.data.name);

    if (list === "duplicate")
      return context.json(apiError("conflict", "A list with this name already exists"), 409);
    hub.publish({ type: "tasks" });

    return context.json(list, 201);
  });
  app.post("/api/task-lists/:id", async (context) => {
    const input = TaskListInputSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success) return context.json(apiError("bad-request", "Enter a list name"), 400);
    const list = store.saveList(input.data.name, context.req.param("id"));

    if (list === "duplicate")
      return context.json(apiError("conflict", "A list with this name already exists"), 409);

    if (!list) return context.json(apiError("not-found", "List not found"), 404);
    hub.publish({ type: "tasks" });

    return context.json(list);
  });
  app.post("/api/task-lists/:id/remove", (context) => {
    if (!store.removeList(context.req.param("id")))
      return context.json(apiError("not-found", "List not found"), 404);
    hub.publish({ type: "tasks" });

    return context.json({ removed: true });
  });
  app.post("/api/tasks/:id/remove", async (context) => {
    const input = TaskUpdateSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success) return context.json(apiError("bad-request", "Invalid task version"), 400);

    if (!store.remove(context.req.param("id"), input.data.version))
      return context.json(
        apiError("conflict", "Task changed or was already deleted. Reload before trying again."),
        409,
      );
    hub.publish({ type: "tasks" });

    return context.json({ removed: true });
  });
  app.post("/api/tasks/:id/share", async (context) => {
    const input = TaskShareInputSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success) return context.json(apiError("bad-request", "Invalid share"), 400);
    const shared = store.share(context.req.param("id"), input.data);

    if (!shared) return context.json(apiError("not-found", "Task not found"), 404);
    hub.publish({ type: "tasks" });

    return context.json(shared);
  });
  app.post("/api/tasks/:id/unshare", (context) => {
    const task = store.unshare(context.req.param("id"));

    if (!task) return context.json(apiError("not-found", "Task not found"), 404);
    hub.publish({ type: "tasks" });

    return context.json(task);
  });
  app.get("/api/tasks", (context) => context.json(store.list()));
  app.post("/api/tasks", async (context) => {
    const input = TaskInputSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success)
      return context.json(apiError("bad-request", "Enter a title and a valid date"), 400);

    if (input.data.listId && !store.lists().some((list) => list.id === input.data.listId))
      return context.json(apiError("bad-request", "List not found"), 400);
    const task = store.create(input.data);
    hub.publish({ type: "tasks" });

    return context.json(task, 201);
  });
  app.post("/api/tasks/:id", async (context) => {
    const input = TaskUpdateSchema.safeParse(await context.req.json().catch(() => null));

    if (!input.success) return context.json(apiError("bad-request", "Invalid task update"), 400);

    if (input.data.listId && !store.lists().some((list) => list.id === input.data.listId))
      return context.json(apiError("bad-request", "List not found"), 400);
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
