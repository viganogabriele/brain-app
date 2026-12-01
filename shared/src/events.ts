import { z } from "zod";

import { MessageSchema, RunSchema, ToolStepSchema } from "./chat.ts";
import { SyncStatusSchema } from "./vault.ts";

/**
 * Events on `GET /api/events` (Server-Sent Events). Each SSE message has `event: <type>` and a JSON
 * `data` equal to the whole object below. The stream is privacy-filtered like every read route: with
 * `?private=1` absent, `changed` never names a private path.
 *
 * Client rule: on `hello`, if `version` differs from the last version it saw, refetch everything; on
 * `index`, invalidate what it shows (simplest: every active query).
 */
export const ServerEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("tasks") }),
  z.object({ type: z.literal("threads") }),
  /** A cockpit file (`.brain/theme.md`, `.brain/dashboards/*.md`) changed. */
  z.object({ type: z.literal("cockpit") }),
  z.object({ type: z.literal("hello"), version: z.number() }),
  z.object({ type: z.literal("index"), version: z.number(), changed: z.array(z.string()) }),
  z.object({ type: z.literal("sync"), sync: SyncStatusSchema }),
  /** A run was created or changed status. */
  z.object({ type: z.literal("run"), run: RunSchema }),
  /** Streaming output of a running run. Text chunks concatenate. */
  z.object({
    type: z.literal("run-text"),
    runId: z.string(),
    threadId: z.string(),
    text: z.string(),
  }),
  z.object({
    type: z.literal("run-tool"),
    runId: z.string(),
    threadId: z.string(),
    step: ToolStepSchema,
  }),
  /** A message was stored (the user's, or the assistant's final one). */
  z.object({ type: z.literal("message"), message: MessageSchema }),
]);

export type ServerEvent = z.infer<typeof ServerEventSchema>;

export type ServerEventType = ServerEvent["type"];
