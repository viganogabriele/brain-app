import { registerShareRoutes } from "./http/share.ts";
import { z } from "zod";
import { Server } from "node:http";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createDataDirectory } from "./database.ts";
import { openPreferences } from "./preferences.ts";
import { openStudyStore } from "./study/store.ts";
import { openTaskStore } from "./tasks/store.ts";
import { isLoopbackHost, loadConfig, runsVaultFile } from "./config.ts";
import { ensureVaultClone, vaultHasRepository } from "./sync/bootstrap.ts";
import { accessPolicy, createOidcProvider } from "./auth/oidc.ts";
import { sessionFor } from "./auth/routes.ts";
import { SessionStore } from "./auth/sessions.ts";
import { EventHub, publishIndexChanges } from "./events/hub.ts";
import { readLog } from "./git/log.ts";
import { createApp } from "./http/app.ts";
import { registerAppRoutes, registerMcpAppEndpoint } from "./http/routes/all.ts";
import { openPrivatePaths } from "./index/private-paths.ts";
import { VaultIndex } from "./index/vault-index.ts";
import { createIssuesService } from "./issues/service.ts";
import { openMcpTokenStore } from "./mcp/tokens.ts";
import { watchVault } from "./index/watcher.ts";
import { GitQueue } from "./git/queue.ts";
import { startSyncLoop, syncTick } from "./sync/loop.ts";

const config = loadConfig();

if (config.allowVaultCheck) {
  console.warn(
    "ALLOW_VAULT_CHECK is enabled: .brain/schema.json `check` commands from the vault repository will be executed on this server. Anyone with push access to the vault repository can run code as this process. Prefer BRAIN_CHECK_COMMAND.",
  );
}

if (config.auth.mode === "oidc" && !isLoopbackHost(config.host) && !config.trustProxy) {
  console.warn(
    "AUTH_MODE=oidc is listening on a non-loopback address with TRUST_PROXY=false: if running behind a reverse proxy, all clients share one rate-limit bucket. Set TRUST_PROXY=true when behind Caddy or another trusted proxy.",
  );
}

const cloned = await ensureVaultClone(
  config.vaultPath,
  config.vaultRepo,
  config.gitRemote ?? "origin",
);

if (cloned !== "existing") console.info(`Vault cloned from VAULT_REPO (${cloned})`);

if (config.checkCommand && runsVaultFile(config.checkCommand, config.vaultPath)) {
  console.warn(
    "BRAIN_CHECK_COMMAND names a file inside the vault. Anyone with push access to the vault repository can change it and run code as this process. Keep the check outside the vault and use its absolute path.",
  );
}

const isRepository = await vaultHasRepository(config.vaultPath);
const fixedNow = config.fixedNow;
const now = fixedNow ? () => fixedNow : undefined;

// The index reads the private paths it knew when the server last ran.
createDataDirectory(config.dataPath);

const privatePaths = openPrivatePaths(join(config.dataPath, "app.db"));

const index = await VaultIndex.open(config.vaultPath, {
  timezone: config.timezone,
  now,
  checkCommand: config.checkCommand,
  allowVaultCheck: config.allowVaultCheck,
  privatePaths,
});

const hub = new EventHub();
const unsubscribe = publishIndexChanges(index, hub);

const watcher = watchVault(index, {
  onCockpit: () => hub.publish({ type: "cockpit" }),
  onIssues: () => hub.publish({ type: "issues" }),
});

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

const store = openPreferences(join(config.dataPath, "app.db"));
const tasks = openTaskStore(join(config.dataPath, "app.db"));
const study = openStudyStore(join(config.dataPath, "app.db"), { timezone: config.timezone, now });
const mcpTokens = openMcpTokenStore(join(config.dataPath, "app.db"));
const auth = config.auth;

const sessions =
  auth.mode === "oidc"
    ? new SessionStore(join(config.dataPath, "app.db"), {
        secret: auth.sessionSecret,
        idleMs: auth.sessionIdleMs,
        absoluteMs: auth.sessionAbsoluteMs,
      })
    : null;

if (auth.mode === "oidc" && sessions?.applyPolicy(accessPolicy(auth)))
  console.info("The sign-in rules are new or have changed: everyone has to sign in again.");

const purgeSessions = sessions ? setInterval(() => sessions.purge(), 15 * 60_000) : null;

purgeSessions?.unref();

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

// Tasks made from an issue before tasks remembered that, or whose project became private since.
await createIssuesService({ root: config.vaultPath, index, queue, tasks })
  .rememberPrivateTasks()
  .catch((error) => console.error("Could not mark the tasks of private issues", error));

const appServices = {
  config,
  index,
  hub,
  queue,
  tasks,
  study,
  mcpTokens,
  isRepository,
  actor:
    auth.mode === "oidc" && sessions
      ? (context: Parameters<typeof sessionFor>[0]) =>
          sessionFor(context, sessions)?.user.sub ?? null
      : undefined,
};

const app = createApp({
  guestRoutes: (routes) =>
    registerShareRoutes(routes, tasks, hub, { trustProxy: config.trustProxy }),
  mcpRoutes: (routes) => registerMcpAppEndpoint(routes, appServices),
  config,
  index,
  hub,
  sync: queue,
  readLog,
  now,
  oidc:
    auth.mode === "oidc" && sessions ? { sessions, provider: createOidcProvider(auth) } : undefined,
  register(routes) {
    registerAppRoutes(routes, appServices);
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

  await queue.run("shutdown", async () => {});
  await watcher.close();
  tasks.close();
  study.close();
  mcpTokens.close();

  if (purgeSessions) clearInterval(purgeSessions);
  sessions?.close();
  store.close();
  index.close();
  privatePaths.close();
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
