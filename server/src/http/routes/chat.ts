import { isAbsolute } from "node:path";
import type { Context, Hono } from "hono";
import { z } from "zod";
import {
  CreateThreadRequestSchema,
  SendMessageRequestSchema,
  UpdateThreadRequestSchema,
} from "@brain/shared";
import type { ApiErrorCode } from "@brain/shared";
import type { ChatStore } from "../../chat/store.ts";
import { ChatError } from "../../chat/runner.ts";
import type { RunManager } from "../../chat/runner.ts";
import { apiError } from "../errors.ts";

export interface ChatRouteDeps {
  manager: RunManager;
  store: ChatStore;
}

const CODES = {
  "not-found": { code: "not-found", status: 404 },
  conflict: { code: "conflict", status: 409 },
  invalid: { code: "invalid", status: 422 },
  "sync-blocked": { code: "sync-blocked", status: 423 },
} as const;

export function chatFailure(c: Context, error: ChatError): Response {
  const { code, status } = CODES[error.kind];

  return c.json(apiError(code satisfies ApiErrorCode, error.message), status);
}

export function badRequest(c: Context, message: string): Response {
  return c.json(apiError("bad-request", message), 400);
}

/** Runs a handler, answering a `ChatError` with its status; any other error is a bug and propagates. */
export async function guarded(c: Context, handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof ChatError) return chatFailure(c, error);

    throw error;
  }
}

const JsonValue = z.json();

type JsonValue = z.infer<typeof JsonValue>;

/** The JSON body, `{}` when absent; null when it is not valid JSON. */
export async function jsonBody(c: Context): Promise<JsonValue> {
  const text = await c.req.text();

  if (text.trim() === "") return {};

  try {
    return JsonValue.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

function safeAttachment(path: string): boolean {
  return (
    path !== "" &&
    !isAbsolute(path) &&
    !path.includes("\0") &&
    !/[\r\n]/.test(path) &&
    !path.split("/").includes("..")
  );
}

export function registerChatRoutes(app: Hono, deps: ChatRouteDeps): void {
  const { manager, store } = deps;

  app.get("/api/threads", (c) => c.json(store.listThreads()));

  app.post("/api/threads", async (c) => {
    const body = CreateThreadRequestSchema.safeParse(await jsonBody(c));

    if (!body.success) return badRequest(c, "Invalid thread");

    return c.json(manager.createThread(body.data.title));
  });

  app.post("/api/threads/:id/remove", (c) =>
    guarded(c, async () => {
      manager.deleteThread(c.req.param("id"));

      return c.json({ removed: true });
    }),
  );

  app.get("/api/threads/:id", (c) => {
    const thread = store.getThread(c.req.param("id"));

    if (!thread) return c.json(apiError("not-found", "Thread not found"), 404);

    return c.json({
      thread,
      messages: store.listMessages(thread.id),
      runs: store.listRuns(thread.id),
    });
  });

  app.patch("/api/threads/:id", (c) =>
    guarded(c, async () => {
      const body = UpdateThreadRequestSchema.safeParse(await jsonBody(c));

      if (!body.success) return badRequest(c, "Invalid thread update");

      return c.json(manager.updateThread(c.req.param("id"), body.data));
    }),
  );

  app.post("/api/threads/:id/messages", (c) =>
    guarded(c, async () => {
      const body = SendMessageRequestSchema.safeParse(await jsonBody(c));

      if (!body.success) return badRequest(c, "Invalid message");

      if (!body.data.attachments.every(safeAttachment))
        return badRequest(c, "Attachments must be vault paths");

      return c.json(manager.send(c.req.param("id"), body.data));
    }),
  );

  app.post("/api/runs/:id/stop", (c) =>
    guarded(c, async () => c.json(manager.stop(c.req.param("id")))),
  );

  app.post("/api/runs/:id/approve", (c) =>
    guarded(c, async () => c.json(await manager.approve(c.req.param("id")))),
  );

  app.post("/api/runs/:id/reject", (c) =>
    guarded(c, async () => c.json(await manager.reject(c.req.param("id")))),
  );

  app.get("/api/runs/:id/diff", (c) =>
    guarded(c, async () => c.json(await manager.diff(c.req.param("id")))),
  );
}
