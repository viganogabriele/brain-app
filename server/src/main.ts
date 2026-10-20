import { Server } from "node:http";
import { serve } from "@hono/node-server";
import { loadConfig } from "./config.ts";
import { EventHub, publishIndexChanges } from "./events/hub.ts";
import { readLog } from "./git/log.ts";
import { createApp } from "./http/app.ts";
import { VaultIndex } from "./index/vault-index.ts";
import { watchVault } from "./index/watcher.ts";
import { localSyncStatus } from "./sync/status.ts";

const config = loadConfig();
const index = await VaultIndex.open(config.vaultPath, { timezone: config.timezone });
const hub = new EventHub();
const unsubscribe = publishIndexChanges(index, hub);
const watcher = watchVault(index);

const app = createApp({
  config,
  index,
  hub,
  sync: localSyncStatus(config.gitRemote !== null),
  readLog,
});

const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, () => {
  console.info(`Brain listening at http://${config.host}:${config.port}`);
});

let closing = false;

async function close() {
  if (closing) return;
  closing = true;
  server.close();

  if (server instanceof Server) server.closeAllConnections();
  unsubscribe();
  await watcher.close();
  index.close();
}

process.once("SIGINT", () => {
  void close();
});

process.once("SIGTERM", () => {
  void close();
});
