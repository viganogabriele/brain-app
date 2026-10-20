import { Server } from "node:http";
import { serve } from "@hono/node-server";
import { loadConfig } from "./config.ts";
import { EventHub, publishIndexChanges } from "./events/hub.ts";
import { readLog } from "./git/log.ts";
import { createApp } from "./http/app.ts";
import { VaultIndex } from "./index/vault-index.ts";
import { watchVault } from "./index/watcher.ts";
import { GitQueue } from "./git/queue.ts";
import { git } from "./git/run.ts";
import { startSyncLoop, syncTick } from "./sync/loop.ts";

const config = loadConfig();
const index = await VaultIndex.open(config.vaultPath, { timezone: config.timezone });
const hub = new EventHub();
const unsubscribe = publishIndexChanges(index, hub);
const watcher = watchVault(index);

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

const app = createApp({
  config,
  index,
  hub,
  sync: queue,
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
  stopSync();
  stopStatus();
  await watcher.close();
  index.close();
}

process.once("SIGINT", () => {
  void close();
});

process.once("SIGTERM", () => {
  void close();
});
