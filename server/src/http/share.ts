import { createHash } from "node:crypto";

import { GuestChangeSchema } from "@brain/shared";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { RateLimiter } from "../auth/rate-limit.ts";
import type { EventHub } from "../events/hub.ts";
import type { TaskStore } from "../tasks/store.ts";
import { clientAddress } from "./client-ip.ts";
import { SHARE_SCRIPT, sharePage } from "./share-page.ts";

const request = z.object({
  key: z.string().regex(/^[a-f0-9]{64}$/),
  change: GuestChangeSchema.optional(),
});

/**
 * The page a friend opens from a shared link, registered before sign-in. The secret stays in the URL's
 * fragment, so it reaches neither logs nor the page request, and it opens a single task.
 * Changes are limited per link too: each one bumps the task's version, and a loop of them would make every
 * edit of the owner a conflict.
 */
export function registerShareRoutes(
  app: Hono,
  store: TaskStore,
  hub: EventHub,
  { trustProxy = false }: { trustProxy?: boolean } = {},
) {
  const requests = new RateLimiter(60, 60_000);
  const changes = new RateLimiter(10, 60_000);

  app.use("/share/*", async (c, next) => {
    if (!requests.take(clientAddress(c, trustProxy))) {
      c.header("Cache-Control", "no-store");

      return c.text("Too many requests", 429);
    }

    await next();

    return c.res;
  });
  app.get("/share", (c) => {
    c.header("Cache-Control", "no-store");

    return c.html(sharePage(c.get("secureHeadersNonce") ?? ""));
  });
  app.get("/share/app.js", (c) => {
    c.header("Cache-Control", "no-cache");

    return c.body(SHARE_SCRIPT, 200, { "Content-Type": "application/javascript" });
  });
  app.post("/share/task", bodyLimit({ maxSize: 16_384 }), async (c) => {
    c.header("Cache-Control", "no-store");
    const parsed = request.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) return c.body(null, 404);
    const { key, change } = parsed.data;

    if (change && !changes.take(createHash("sha256").update(key).digest("hex")))
      return c.body(null, 429);

    const task = store.guest(key, change);

    if (task === null) return c.body(null, 404);

    if (task === "conflict") return c.body(null, 409);

    if (change) hub.publish({ type: "tasks" });

    return c.json(task);
  });
}
