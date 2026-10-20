import type { Context } from "hono";

/** `GET /api/health`: liveness for the container healthcheck. */
export function health(version: () => number) {
  return (c: Context) => c.json({ ok: true, version: version() });
}
