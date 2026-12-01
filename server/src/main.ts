import { z } from "zod";
import { registerGithubRoutes } from "./http/routes/github.ts";
import { chatModels } from "./agent/models.ts";
import { Server } from "node:http";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import type { ProviderName } from "@brain/shared";
import { createClaudeProvider } from "./agent/claude.ts";
import { createCodexProvider } from "./agent/codex.ts";
import type { AgentProvider } from "./agent/provider.ts";
import { RunManager } from "./chat/runner.ts";
import { openStore } from "./chat/store.ts";
import { openTaskStore } from "./tasks/store.ts";
import { registerTaskRoutes } from "./http/routes/tasks.ts";
import { loadConfig } from "./config.ts";
import { EventHub, publishIndexChanges } from "./events/hub.ts";
import { readLog } from "./git/log.ts";
import { createApp } from "./http/app.ts";
import { registerChatRoutes } from "./http/routes/chat.ts";
import { registerOpsRoutes } from "./http/routes/ops.ts";
import { registerCockpitRoutes } from "./http/routes/cockpit.ts";
import { createCockpitService } from "./cockpit/service.ts";
import { registerUndoRoute } from "./http/routes/undo.ts";
import { VaultIndex } from "./index/vault-index.ts";
import { watchVault } from "./index/watcher.ts";
import { GitQueue } from "./git/queue.ts";
import { git } from "./git/run.ts";
import { startSyncLoop, syncTick } from "./sync/loop.ts";

const config = loadConfig();
const index = await VaultIndex.open(config.vaultPath, { timezone: config.timezone });
const hub = new EventHub();
const unsubscribe = publishIndexChanges(index, hub);
const watcher = watchVault(index, { onCockpit: () => hub.publish({ type: "cockpit" }) });

const isRepository =
  (await git(config.vaultPath, ["rev-parse", "--is-inside-work-tree"])).stdout.trim() === "true";

if (!isRepository) {
  console.warn(`${config.vaultPath} is not a git repository: changes will not be committed.`);
}

const queue = new GitQueue({
  root: config.vaultPath,
  author: config.gitAuthor,
  remote: config.gitRemote,
});

const stopStatus = queue.onStatus((sync) => hub.publish({ type: "sync", sync }));
const tick = () => syncTick(queue).catch((error) => console.error("Git sync failed", error));
const stopSync = isRepository ? startSyncLoop(queue, { intervalMs: 30_000 }) : () => {};

if (isRepository) void tick();

await mkdir(config.dataPath, { recursive: true });

const store = openStore(join(config.dataPath, "app.db"));
const tasks = openTaskStore(join(config.dataPath, "app.db"));

if (!store.getPreference("legacyTasksImported", z.boolean())) {
  for (const collection of index.collections({ includePrivate: false })) {
    if (collection.doneField)
      tasks.importLegacy(
        (index.items(collection.name, { includePrivate: false }) ?? []).flatMap((item) => {
          const detail = index.item(item.path, { includePrivate: false });

          return detail ? [detail] : [];
        }),
        collection.doneField,
        collection.fields.find((field) => field.type === "date" && field.agenda)?.name ?? null,
      );
  }

  store.setPreference("legacyTasksImported", z.boolean(), true);
}

const providers = new Map<ProviderName, AgentProvider>();

for (const name of config.agentProviders) {
  if (name === "claude")
    providers.set(name, createClaudeProvider({ defaultModel: config.claudeModel }));
  else if (name === "codex") providers.set(name, createCodexProvider({ model: config.codexModel }));
  else console.warn(`Unknown agent provider: ${name}`);
}

const manager = new RunManager({
  config,
  store,
  queue,
  index,
  hub,
  providers,
  worktreesDir: join(config.dataPath, "worktrees"),
});

await manager.start();

const app = createApp({
  config,
  index,
  hub,
  sync: queue,
  readLog,
  agentEnabled: providers.size > 0,
  register(routes) {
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
  },
});

const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, () => {
  console.info(`Brain listening at http://${config.host}:${config.port}`);
});

let closing = false;

async function close() {
  if (closing) return;
  closing = true;

  const deadline = setTimeout(() => {
    console.error("Shutdown timed out");
    process.exit(1);
  }, 15_000);

  deadline.unref();
  server.close();

  if (server instanceof Server) server.closeAllConnections();
  unsubscribe();
  stopSync();
  stopStatus();
  await manager.close();
  await queue.run("shutdown", async () => {});
  await watcher.close();
  tasks.close();
  store.close();
  index.close();
  clearTimeout(deadline);
}

process.once("SIGINT", () => {
  void close().catch((error) => {
    console.error("Shutdown failed", error);
    process.exitCode = 1;
  });
});

process.once("SIGTERM", () => {
  void close().catch((error) => {
    console.error("Shutdown failed", error);
    process.exitCode = 1;
  });
});

process.on("unhandledRejection", (error) => {
  console.error("Unhandled rejection", error);
  process.exitCode = 1;
  void close().catch((cause) => {
    console.error("Shutdown failed", cause);
  });
});
