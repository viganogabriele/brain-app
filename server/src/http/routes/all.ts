import type { Context, Hono } from "hono";

import { createCockpitService } from "../../cockpit/service.ts";
import type { Config } from "../../config.ts";
import type { EventHub } from "../../events/hub.ts";
import type { GitQueue } from "../../git/queue.ts";
import type { VaultIndex } from "../../index/vault-index.ts";
import { createIssuesService } from "../../issues/service.ts";
import {
  registerMcpEndpoint,
  registerMcpOwnerRoutes,
  type McpSecurityEvent,
} from "../../mcp/routes.ts";
import type { McpTokenStore } from "../../mcp/tokens.ts";
import { createOpsService } from "../../ops/service.ts";
import { syncTick } from "../../sync/loop.ts";
import { visibleSyncStatus } from "../../sync/status.ts";
import type { StudyStore } from "../../study/store.ts";
import type { TaskStore } from "../../tasks/store.ts";
import { createUpdateService } from "../../update/service.ts";
import { registerCockpitRoutes } from "./cockpit.ts";
import { registerGithubRoutes } from "./github.ts";
import { registerIssueRoutes } from "./issues.ts";
import { registerOpsRoutes } from "./ops.ts";
import { registerStudyRoutes } from "./study.ts";
import { registerTaskRoutes } from "./tasks.ts";
import { registerUndoRoute } from "./undo.ts";
import { registerUpdateRoutes } from "./update.ts";

export interface AppServices {
  config: Config;
  index: VaultIndex;
  hub: EventHub;
  queue: GitQueue;
  tasks: TaskStore;
  study?: StudyStore;
  mcpTokens?: McpTokenStore;
  mcpLog?: (event: McpSecurityEvent) => void;
  isRepository: boolean;
  actor?: (context: Context) => string | null;
}

/** Registers the `/mcp` Streamable HTTP endpoint backed by the shared server services (`agent:` commits). */
export function registerMcpAppEndpoint(
  routes: Hono,
  services: AppServices & { mcpTokens: McpTokenStore; study: StudyStore },
): void {
  const { config, index, hub, queue, tasks, study, mcpTokens } = services;
  const fixedNow = config.fixedNow;

  registerMcpEndpoint(routes, {
    tokens: mcpTokens,
    trustProxy: config.trustProxy,
    serverVersion: config.revision ?? "0.1.0",
    log: services.mcpLog,
    tools: {
      index,
      tasks,
      study,
      hub,
      ops: createOpsService({ root: config.vaultPath, index, queue, origin: "agent" }),
      issues: createIssuesService({
        root: config.vaultPath,
        index,
        queue,
        tasks,
        now: fixedNow ? () => fixedNow : undefined,
        changed: () => hub.publish({ type: "issues" }),
        tasksChanged: () => hub.publish({ type: "tasks" }),
        origin: "agent",
      }),
    },
  });
}

/** Every `/api` route beyond the read API, as the server registers them (also used by the auth tests). */
export function registerAppRoutes(routes: Hono, services: AppServices): void {
  const { config, index, hub, queue, tasks } = services;
  const fixedNow = config.fixedNow;

  routes.post("/api/sync/retry", async (context) => {
    if (services.isRepository)
      await syncTick(queue).catch((error) => console.error("Git sync failed", error));

    return context.json(
      visibleSyncStatus(
        queue.get(),
        (path) => index.isPrivatePath(path),
        context.req.query("private") === "1",
      ),
    );
  });
  registerTaskRoutes(routes, tasks, hub);

  if (services.study) registerStudyRoutes(routes, services.study, hub);
  registerIssueRoutes(
    routes,
    createIssuesService({
      root: config.vaultPath,
      index,
      queue,
      tasks,
      now: fixedNow ? () => fixedNow : undefined,
      changed: () => hub.publish({ type: "issues" }),
      tasksChanged: () => hub.publish({ type: "tasks" }),
    }),
  );
  registerGithubRoutes(routes, index, config.githubToken);
  registerUndoRoute(routes, { root: config.vaultPath, queue, index });
  registerOpsRoutes(routes, { root: config.vaultPath, index, queue });
  registerCockpitRoutes(
    routes,
    createCockpitService({
      root: config.vaultPath,
      index,
      queue,
      author: config.gitAuthor?.name ?? null,
      timezone: config.timezone,
      changed: () => hub.publish({ type: "cockpit" }),
    }),
  );
  const auth = config.auth;
  const actor = services.actor ?? (auth.mode === "tailscale" ? () => auth.allowedUser : undefined);

  if (services.mcpTokens) {
    registerMcpOwnerRoutes(routes, {
      tokens: services.mcpTokens,
      trustProxy: config.trustProxy,
      actor,
      log: services.mcpLog,
    });
  }

  registerUpdateRoutes(routes, {
    service: createUpdateService({
      updater: config.updater,
      revision: config.revision,
      canRequest: auth.mode !== "none",
      now: fixedNow ? () => fixedNow : undefined,
    }),
    authMode: auth.mode,
    trustProxy: config.trustProxy,
    actor,
  });
}
