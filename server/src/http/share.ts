import { GuestChangeSchema } from "@brain/shared";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { EventHub } from "../events/hub.ts";
import type { TaskStore } from "../tasks/store.ts";
import { SHARE_SCRIPT, sharePage } from "./share-page.ts";

const request = z.object({
  key: z.string().regex(/^[a-f0-9]{64}$/),
  change: GuestChangeSchema.optional(),
});

/**
 * The page a friend opens from a shared link, registered before sign-in. The secret stays in the URL's
 * fragment, so it reaches neither logs nor the page request, and it opens a single task.
 */
export function registerShareRoutes(app: Hono, store: TaskStore, hub: EventHub) {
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
    const task = store.guest(parsed.data.key, parsed.data.change);

    if (task === null) return c.body(null, 404);

    if (task === "conflict") return c.body(null, 409);

    if (parsed.data.change) hub.publish({ type: "tasks" });

    return c.json(task);
  });
}
