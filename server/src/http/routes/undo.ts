import type { Hono } from "hono";
import { UndoRequestSchema } from "@brain/shared";
import type { WriteResult } from "@brain/shared";
import type { RunManager } from "../../chat/runner.ts";
import { badRequest, guarded, jsonBody } from "./chat.ts";

export interface UndoRouteDeps {
  manager: RunManager;
}

export function registerUndoRoute(app: Hono, deps: UndoRouteDeps): void {
  app.post("/api/ops/undo", (c) =>
    guarded(c, async () => {
      const body = UndoRequestSchema.safeParse(await jsonBody(c));

      if (!body.success) return badRequest(c, "Invalid undo request");
      const { commit } = await deps.manager.undo(body.data.commit);
      const result: WriteResult = { commit, path: null, hash: null };

      return c.json(result);
    }),
  );
}
