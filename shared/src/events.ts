import { z } from "zod";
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

  /** A cockpit file (`.brain/theme.md`, `.brain/dashboards/*.md`) changed. */
  z.object({ type: z.literal("cockpit") }),

  /** Study subjects, sessions, goals or the timer changed. */
  z.object({ type: z.literal("study") }),

  /** An internal issue file (`.brain/issues/**`) changed. */
  z.object({ type: z.literal("issues") }),
  z.object({ type: z.literal("hello"), version: z.number() }),
  z.object({ type: z.literal("index"), version: z.number(), changed: z.array(z.string()) }),
  z.object({ type: z.literal("sync"), sync: SyncStatusSchema }),
]);

export type ServerEvent = z.infer<typeof ServerEventSchema>;

export type ServerEventType = ServerEvent["type"];
