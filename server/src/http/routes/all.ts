import type { Hono } from "hono";

import { chatModels } from "../../agent/models.ts";
import type { RunManager } from "../../chat/runner.ts";
import type { ChatStore } from "../../chat/store.ts";
import { createCockpitService } from "../../cockpit/service.ts";
import type { Config } from "../../config.ts";
import type { EventHub } from "../../events/hub.ts";
import type { GitQueue } from "../../git/queue.ts";
import type { VaultIndex } from "../../index/vault-index.ts";
import { syncTick } from "../../sync/loop.ts";
import type { TaskStore } from "../../tasks/store.ts";
import { registerChatRoutes } from "./chat.ts";
import { registerCockpitRoutes } from "./cockpit.ts";
import { registerGithubRoutes } from "./github.ts";
import { registerOpsRoutes } from "./ops.ts";
import { registerTaskRoutes } from "./tasks.ts";
import { registerUndoRoute } from "./undo.ts";

export interface AppServices {
  config: Config;
  index: VaultIndex;
  hub: EventHub;
  queue: GitQueue;
  tasks: TaskStore;
  store: ChatStore;
  manager: RunManager;
  isRepository: boolean;
}

/** Every `/api` route beyond the read API, as the server registers them (also used by the auth tests). */
export function registerAppRoutes(routes: Hono, services: AppServices): void {
  const { config, index, hub, queue, tasks, store, manager } = services;

  routes.post("/api/sync/retry", async (context) => {
    if (services.isRepository)
      await syncTick(queue).catch((error) => console.error("Git sync failed", error));

    return context.json(queue.get());
  });
  registerTaskRoutes(routes, tasks, hub);
  registerGithubRoutes(routes, index);
  routes.get("/api/chat/models", async (context) => context.json(await chatModels(config)));
  registerChatRoutes(routes, { manager, store });
  registerUndoRoute(routes, { manager });
  registerOpsRoutes(routes, { root: config.vaultPath, index, queue });
  registerCockpitRoutes(
    routes,
    createCockpitService({
      root: config.vaultPath,
      index,
      queue,
      timezone: config.timezone,
      changed: () => hub.publish({ type: "cockpit" }),
    }),
  );
}
