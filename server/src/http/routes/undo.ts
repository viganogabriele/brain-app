import type { Hono } from "hono";
import { UndoRequestSchema, type WriteResult } from "@brain/shared";
import { z } from "zod";
import type { GitQueue } from "../../git/queue.ts";
import { git } from "../../git/run.ts";
import type { VaultIndex } from "../../index/vault-index.ts";
import { apiError } from "../errors.ts";

export function registerUndoRoute(
  app: Hono,
  {
    root,
    queue,
    index,
  }: {
    root: string;
    queue: GitQueue;
    index: VaultIndex;
  },
): void {
  app.post("/api/ops/undo", async (c) => {
    const body = UndoRequestSchema.safeParse(await c.req.json().catch(() => null));

    if (!body.success) return c.json(apiError("bad-request", "Invalid undo request"), 400);

    const resolved = await git(root, [
      "rev-parse",
      "--verify",
      "--end-of-options",
      `${body.data.commit}^{commit}`,
    ]);

    if (resolved.code !== 0) return c.json(apiError("not-found", "Commit not found"), 404);

    try {
      await queue.commitStray();
      await queue.pull();
      const result = await queue.revert(resolved.stdout.trim());

      if (!result.ok) {
        console.warn("Undo rejected", { reason: result.reason, message: result.message });

        if (result.reason === "conflict")
          return c.json(apiError("conflict", "Undo conflicted with newer changes"), 409);

        if (result.reason === "not-found")
          return c.json(apiError("not-found", "Commit not found"), 404);

        return c.json(apiError("invalid", "This commit cannot be undone"), 422);
      }

      // A local revert has already succeeded. A sync failure must not invite a second revert.
      await index.reload().catch((error) => console.error("Could not reload the index", error));
      await queue.push().catch((error) => console.error("Could not push undo", error));

      return c.json({ commit: result.commit, path: null, hash: null } satisfies WriteResult);
    } catch (error) {
      if (z.object({ status: z.literal(423) }).safeParse(error).success)
        return c.json(apiError("sync-blocked", "Sync conflict: writes are stopped"), 423);

      throw error;
    }
  });
}
