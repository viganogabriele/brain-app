import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ApiErrorSchema,
  MCP_TOKEN_PREFIX,
  McpTokenCreateResultSchema,
  McpTokenSummarySchema,
  type ServerEvent,
} from "@brain/shared";
import Database from "better-sqlite3";
import type { Hono } from "hono";
import { OAuth2Server } from "oauth2-mock-server";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { createOidcProvider } from "../../src/auth/oidc.ts";
import { SESSION_COOKIE } from "../../src/auth/routes.ts";
import { SessionStore } from "../../src/auth/sessions.ts";
import { loadConfig, type Config } from "../../src/config.ts";
import { EventHub } from "../../src/events/hub.ts";
import { readLog } from "../../src/git/log.ts";
import { GitQueue } from "../../src/git/queue.ts";
import { createApp } from "../../src/http/app.ts";
import { registerAppRoutes, registerMcpAppEndpoint } from "../../src/http/routes/all.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { registerMcpEndpoint, type McpSecurityEvent } from "../../src/mcp/routes.ts";
import { openMcpTokenStore, type McpTokenStore } from "../../src/mcp/tokens.ts";
import type { JsonObject, JsonValue } from "../../src/mcp/tools.ts";
import { createIssuesService } from "../../src/issues/service.ts";
import { createOpsService } from "../../src/ops/service.ts";
import { openStudyStore, type StudyStore } from "../../src/study/store.ts";
import { openTaskStore, type TaskStore } from "../../src/tasks/store.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

const PUBLIC = "https://brain.test";
const SECRET = "a-session-secret-that-is-long-enough-for-tests";

const RpcResponseSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]),
  result: z.record(z.string(), z.unknown()).optional(),
  error: z
    .object({
      code: z.number(),
      message: z.string(),
    })
    .optional(),
});

const ToolResultSchema = z.object({
  isError: z.boolean().optional(),
  content: z.array(z.object({ type: z.literal("text"), text: z.string() })),
  structuredContent: z.record(z.string(), z.unknown()).optional(),
});

interface TestHarness {
  app: Hono;
  vaultRoot: string;
  dataDir: string;
  index: VaultIndex;
  tasks: TaskStore;
  study: StudyStore;
  tokens: McpTokenStore;
  hub: EventHub;
  events: McpSecurityEvent[];
  clock: { now: number };
  close: () => Promise<void>;
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();

    if (fn) await fn();
  }
});

async function createLocalHarness(options?: {
  authFailureRateLimit?: number;
  requestRateLimit?: number;
}): Promise<TestHarness> {
  const vault = await copyExampleVault({ git: true });
  const dataDir = await mkdtemp(join(tmpdir(), "brain-mcp-"));
  const dbPath = join(dataDir, "app.db");
  const clock = { now: Date.UTC(2026, 11, 20, 12, 0, 0) };

  const config = loadConfig({
    VAULT_PATH: vault.root,
    DATA_PATH: dataDir,
    TZ: "UTC",
    BRAIN_REVISION: "abc1234",
  });

  const index = await VaultIndex.open(vault.root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  const hub = new EventHub();
  const queue = new GitQueue({ root: vault.root, author: null, remote: null });
  const tasks = openTaskStore(dbPath);
  const study = openStudyStore(dbPath, { timezone: "UTC", now: () => new Date(clock.now) });
  const tokens = openMcpTokenStore(dbPath, { now: () => clock.now });
  const events: McpSecurityEvent[] = [];

  const services = {
    config,
    index,
    hub,
    queue,
    tasks,
    study,
    mcpTokens: tokens,
    mcpLog: (event: McpSecurityEvent) => events.push(event),
    isRepository: true,
  };

  const app = createApp({
    config,
    index,
    hub,
    sync: queue,
    readLog,
    mcpRoutes(routes) {
      if (options?.authFailureRateLimit !== undefined || options?.requestRateLimit !== undefined) {
        registerMcpEndpoint(routes, {
          tokens,
          trustProxy: false,
          serverVersion: "abc1234",
          log: services.mcpLog,
          authFailureRateLimit: options.authFailureRateLimit,
          requestRateLimit: options.requestRateLimit,
          tools: {
            index,
            tasks,
            study,
            hub,
            ops: createOpsService({ root: vault.root, index, queue, origin: "agent" }),
            issues: createIssuesService({
              root: vault.root,
              index,
              queue,
              tasks,
              changed: () => hub.publish({ type: "issues" }),
              tasksChanged: () => hub.publish({ type: "tasks" }),
              origin: "agent",
            }),
          },
        });
      } else {
        registerMcpAppEndpoint(routes, services);
      }
    },
    register(routes) {
      registerAppRoutes(routes, services);
    },
  });

  const close = async () => {
    tokens.close();
    tasks.close();
    study.close();
    index.close();
    await vault.cleanup();
    await rm(dataDir, { recursive: true, force: true });
  };

  cleanups.push(close);

  return {
    app,
    vaultRoot: vault.root,
    dataDir,
    index,
    tasks,
    study,
    tokens,
    hub,
    events,
    clock,
    close,
  };
}

/** A client without private access can only add documents to a category where it sees one. */
async function seedCategory(h: TestHarness, category: string) {
  const path = `documents/${category}/welcome.md`;
  await mkdir(join(h.vaultRoot, "documents", category), { recursive: true });
  await writeFile(join(h.vaultRoot, path), "# Welcome\n");
  await h.index.reload([path]);
}

async function mcpPost(
  app: Hono,
  token: string,
  payload: JsonValue,
  options?: { url?: string; headers?: Record<string, string> },
): Promise<Response> {
  return app.request(options?.url ?? "http://localhost/mcp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...options?.headers,
    },
    body: JSON.stringify(payload),
  });
}

async function callTool(app: Hono, token: string, name: string, args: JsonObject = {}) {
  const response = await mcpPost(app, token, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });

  expect(response.status).toBe(200);
  const rpc = RpcResponseSchema.parse(await response.json());
  expect(rpc.error).toBeUndefined();
  const result = ToolResultSchema.parse(rpc.result);

  return {
    isError: result.isError === true,
    text: result.content[0]?.text ?? "",
    data: result.structuredContent,
  };
}

describe("MCP token store", () => {
  it("stores only SHA-256 hashes, enforces expiry and revocation, and throttles last_used_at", async () => {
    const dir = await mkdtemp(join(tmpdir(), "brain-mcp-store-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const dbPath = join(dir, "app.db");
    let now = Date.UTC(2026, 11, 20, 10, 0, 0);
    const store = openMcpTokenStore(dbPath, { now: () => now });
    cleanups.push(async () => store.close());

    const created = store.create({
      name: "Claude Code laptop",
      allowPrivate: false,
      expiresInDays: 7,
    });

    expect(created.token.startsWith(MCP_TOKEN_PREFIX)).toBe(true);
    expect(created.record.prefix).toBe(created.token.slice(0, MCP_TOKEN_PREFIX.length + 6));
    expect(created.record.allowPrivate).toBe(false);
    expect(created.record.lastUsedAt).toBeNull();
    expect(created.record.expiresAt).not.toBeNull();

    // Verify plaintext token never appears anywhere in SQLite.
    const rawDb = new Database(dbPath, { readonly: true });

    const row = z
      .object({ token_hash: z.string(), prefix: z.string() })
      .parse(
        rawDb
          .prepare("SELECT token_hash, prefix FROM mcp_tokens WHERE id = ?")
          .get(created.record.id),
      );

    rawDb.close();

    expect(row.token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(row.token_hash).not.toContain(created.token);
    expect(row.prefix).not.toBe(created.token);

    // Authenticates and touches last_used_at.
    const auth1 = store.authenticate(created.token);
    expect(auth1).toEqual({
      id: created.record.id,
      name: "Claude Code laptop",
      allowPrivate: false,
      readOnly: false,
    });
    expect(store.list()[0]?.lastUsedAt).toBe(new Date(now).toISOString());

    // Throttles touches within 60 seconds.
    const firstTouch = now;
    now += 30_000;
    expect(store.authenticate(created.token)).not.toBeNull();
    expect(store.list()[0]?.lastUsedAt).toBe(new Date(firstTouch).toISOString());

    now += 35_000;
    expect(store.authenticate(created.token)).not.toBeNull();
    expect(store.list()[0]?.lastUsedAt).toBe(new Date(now).toISOString());

    // Rejects wrong tokens.
    expect(
      store.authenticate(`${MCP_TOKEN_PREFIX}not-a-valid-token-at-all-0000000000000`),
    ).toBeNull();
    expect(store.authenticate("short")).toBeNull();

    // Revocation immediately invalidates the token.
    expect(store.revoke(created.record.id)).toBe(true);
    expect(store.authenticate(created.token)).toBeNull();
    expect(store.list()[0]?.revokedAt).not.toBeNull();

    // Expiration invalidates an unrevoked token.
    const expiring = store.create({ name: "Short lived", allowPrivate: true, expiresInDays: 1 });
    expect(store.authenticate(expiring.token)?.allowPrivate).toBe(true);
    now += 86_400_000 + 1;
    expect(store.authenticate(expiring.token)).toBeNull();

    // Deletion removes the row.
    expect(store.remove(created.record.id)).toBe(true);
    expect(store.remove("nonexistent")).toBe(false);
    expect(store.list().map((entry) => entry.id)).toEqual([expiring.record.id]);
  });
});

describe("MCP Streamable HTTP protocol and security", () => {
  it("supports initialize, notifications/initialized, ping, tools/list, and batches", async () => {
    const h = await createLocalHarness();
    const { token } = h.tokens.create({ name: "Test client", allowPrivate: false });

    const initResponse = await mcpPost(h.app, token, {
      jsonrpc: "2.0",
      id: "init-1",
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "vitest", version: "1.0.0" },
      },
    });

    expect(initResponse.status).toBe(200);
    expect(initResponse.headers.get("Cache-Control")).toBe("no-store");
    expect(initResponse.headers.get("MCP-Protocol-Version")).toBe("2025-06-18");

    const initRpc = RpcResponseSchema.parse(await initResponse.json());
    expect(initRpc.id).toBe("init-1");
    expect(initRpc.result).toMatchObject({
      protocolVersion: "2025-06-18",
      serverInfo: { name: "brain-app", version: "abc1234" },
      capabilities: { tools: { listChanged: false } },
    });

    // Notification returns 202 Accepted with empty body.
    const notifResponse = await mcpPost(h.app, token, {
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });

    expect(notifResponse.status).toBe(202);
    expect(await notifResponse.text()).toBe("");

    // Ping + tools/list in a batch.
    const batchResponse = await mcpPost(h.app, token, [
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ]);

    expect(batchResponse.status).toBe(200);
    const batch = z.array(RpcResponseSchema).parse(await batchResponse.json());
    expect(batch).toHaveLength(2);
    expect(batch[0]?.result).toEqual({});

    const toolsList = z
      .object({ tools: z.array(z.object({ name: z.string() })) })
      .parse(batch[1]?.result);

    expect(toolsList.tools.map((tool) => tool.name)).toContain("list_tasks");
    expect(toolsList.tools.map((tool) => tool.name)).toContain("create_document");
    expect(toolsList.tools.map((tool) => tool.name)).toContain("attach_document_to_item");

    // Unknown method / unknown tool / invalid JSON.
    const unknownMethod = await mcpPost(h.app, token, {
      jsonrpc: "2.0",
      id: 3,
      method: "resources/list",
    });

    expect(RpcResponseSchema.parse(await unknownMethod.json()).error?.code).toBe(-32601);

    const unknownTool = await mcpPost(h.app, token, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "nonexistent_tool", arguments: {} },
    });

    expect(RpcResponseSchema.parse(await unknownTool.json()).error?.code).toBe(-32602);

    const badJson = await h.app.request("http://localhost/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: "{not-json",
    });

    expect(badJson.status).toBe(400);
    expect(RpcResponseSchema.parse(await badJson.json()).error?.code).toBe(-32700);
  });

  it("enforces Bearer auth, HTTP methods, content types, protocol headers, and rate limits", async () => {
    const h = await createLocalHarness({ authFailureRateLimit: 2, requestRateLimit: 3 });
    const { token } = h.tokens.create({ name: "Rate-limited client", allowPrivate: false });

    // Missing token -> 401 + WWW-Authenticate.
    const missing = await h.app.request("http://localhost/mcp", { method: "POST" });
    expect(missing.status).toBe(401);
    expect(missing.headers.get("WWW-Authenticate")).toContain("Bearer");
    expect(missing.headers.get("Cache-Control")).toBe("no-store");

    // Invalid token -> 401, then 3rd failure -> 429 rate limited.
    const bad1 = await mcpPost(h.app, `${MCP_TOKEN_PREFIX}${"a".repeat(40)}`, {
      jsonrpc: "2.0",
      id: 1,
      method: "ping",
    });

    expect(bad1.status).toBe(401);

    const bad2 = await mcpPost(h.app, `${MCP_TOKEN_PREFIX}${"b".repeat(40)}`, {
      jsonrpc: "2.0",
      id: 1,
      method: "ping",
    });

    expect(bad2.status).toBe(429);

    // GET and DELETE -> 405 with Allow: POST (counts against per-token limit).
    const getResp = await h.app.request("http://localhost/mcp", {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(getResp.status).toBe(405);
    expect(getResp.headers.get("Allow")).toBe("POST");

    // Non-JSON Content-Type -> 415.
    const wrongType = await h.app.request("http://localhost/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "text/plain",
      },
      body: "{}",
    });

    expect(wrongType.status).toBe(415);

    // Unsupported MCP-Protocol-Version -> 400.
    const badVersion = await mcpPost(
      h.app,
      token,
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { headers: { "MCP-Protocol-Version": "1999-01-01" } },
    );

    expect(badVersion.status).toBe(400);

    // 4th authenticated request hits per-token rate limit -> 429.
    const limited = await mcpPost(h.app, token, { jsonrpc: "2.0", id: 2, method: "ping" });
    expect(limited.status).toBe(429);

    // JSON-RPC batches are weighted by item count so batching cannot multiply the per-token limit.
    const { token: batchToken } = h.tokens.create({ name: "Batch client", allowPrivate: false });

    const oversizedBatch = await mcpPost(h.app, batchToken, [
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", id: 2, method: "ping" },
      { jsonrpc: "2.0", id: 3, method: "ping" },
      { jsonrpc: "2.0", id: 4, method: "ping" },
    ]);

    expect(oversizedBatch.status).toBe(429);

    // A flood of refused requests leaves one line per key.
    await h.app.request("http://localhost/mcp", { method: "POST" });
    await mcpPost(h.app, token, { jsonrpc: "2.0", id: 3, method: "ping" });

    expect(
      h.events.flatMap((entry) =>
        entry.event === "mcp-rate-limited" ? [entry.tokenId ?? entry.reason] : [],
      ),
    ).toEqual(["auth-failures", h.tokens.list()[1]?.id, h.tokens.list()[0]?.id]);

    // Security log never leaks raw tokens.
    expect(JSON.stringify(h.events)).not.toContain(token);
  });

  it("isolates OIDC cookies from /mcp, rejects MCP tokens on /api/*, and blocks cross-origin /mcp requests", async () => {
    const provider = new OAuth2Server();
    await provider.issuer.keys.generate("RS256");
    await provider.start(0, "127.0.0.1");
    cleanups.push(() => provider.stop());

    const vault = await copyExampleVault({ git: true });
    const dataDir = await mkdtemp(join(tmpdir(), "brain-mcp-oidc-"));
    const dbPath = join(dataDir, "app.db");

    const loaded = loadConfig({
      VAULT_PATH: vault.root,
      DATA_PATH: dataDir,
      TZ: "UTC",
      HOST: "0.0.0.0",
      AUTH_MODE: "oidc",
      PUBLIC_URL: PUBLIC,
      OIDC_ISSUER_URL: "https://id.test",
      OIDC_CLIENT_ID: "brain",
      OIDC_CLIENT_SECRET: "client-secret",
      OIDC_ALLOWED_SUBJECTS: "johndoe",
      SESSION_SECRET: SECRET,
    });

    if (loaded.auth.mode !== "oidc") throw new Error("expected oidc");

    const auth = { ...loaded.auth, issuer: new URL(provider.issuer.url ?? "") };
    const config: Config = { ...loaded, auth };

    const sessions = new SessionStore(dbPath, {
      secret: SECRET,
      idleMs: auth.sessionIdleMs,
      absoluteMs: auth.sessionAbsoluteMs,
    });

    const index = await VaultIndex.open(vault.root, {
      timezone: "UTC",
      checkRunner: { run: async () => [] },
    });

    const hub = new EventHub();
    const queue = new GitQueue({ root: vault.root, author: null, remote: null });
    const tasks = openTaskStore(dbPath);
    const study = openStudyStore(dbPath, { timezone: "UTC" });
    const tokens = openMcpTokenStore(dbPath);

    cleanups.push(async () => {
      tokens.close();
      tasks.close();
      study.close();
      sessions.close();
      index.close();
      await vault.cleanup();
      await rm(dataDir, { recursive: true, force: true });
    });

    const services = {
      config,
      index,
      hub,
      queue,
      tasks,
      study,
      mcpTokens: tokens,
      isRepository: true,
    };

    const app = createApp({
      config,
      index,
      hub,
      sync: queue,
      readLog,
      oidc: { sessions, provider: createOidcProvider(auth, { allowHttp: true }) },
      mcpRoutes: (routes) => registerMcpAppEndpoint(routes, services),
      register: (routes) => registerAppRoutes(routes, services),
    });

    // Create an owner OIDC session directly.
    const ownerSession = sessions.create(
      { sub: "johndoe", name: "Owner", email: "owner@brain.test", picture: null },
      null,
    );

    const sessionCookie = `__Host-${SESSION_COOKIE}=${ownerSession.id}`;

    // Owner creates an MCP token through the authenticated UI API (requires same-origin Origin).
    const createResp = await app.request(`${PUBLIC}/api/mcp-tokens`, {
      method: "POST",
      headers: {
        Cookie: sessionCookie,
        Origin: PUBLIC,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Remote agent", allowPrivate: false }),
    });

    expect(createResp.status).toBe(201);
    const created = McpTokenCreateResultSchema.parse(await createResp.json());

    // Owner can list tokens (without secret).
    const listResp = await app.request(`${PUBLIC}/api/mcp-tokens`, {
      headers: { Cookie: sessionCookie },
    });

    expect(listResp.status).toBe(200);
    const listed = McpTokenSummarySchema.array().parse(await listResp.json());
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(created.token);

    // An OIDC browser session cookie ALONE cannot authenticate to /mcp.
    const cookieOnlyMcp = await app.request(`${PUBLIC}/mcp`, {
      method: "POST",
      headers: {
        Cookie: sessionCookie,
        Origin: PUBLIC,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });

    expect(cookieOnlyMcp.status).toBe(401);

    // An MCP bearer token CANNOT access /api/* owner routes.
    const bearerOnApi = await app.request(`${PUBLIC}/api/mcp-tokens`, {
      headers: { Authorization: `Bearer ${created.token}` },
    });

    expect(bearerOnApi.status).toBe(401);
    expect(ApiErrorSchema.parse(await bearerOnApi.json()).error.code).toBe("unauthenticated");

    // Non-browser MCP client (no Origin or Sec-Fetch-Site) works with valid Bearer token in OIDC mode.
    const validMcp = await mcpPost(
      app,
      created.token,
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { url: `${PUBLIC}/mcp` },
    );

    expect(validMcp.status).toBe(200);

    // Cross-origin browser request to /mcp is refused with 403.
    const crossOriginMcp = await mcpPost(
      app,
      created.token,
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { url: `${PUBLIC}/mcp`, headers: { Origin: "https://evil.example" } },
    );

    expect(crossOriginMcp.status).toBe(403);

    // Untrusted Host to /mcp is refused with 403.
    const evilHostMcp = await mcpPost(
      app,
      created.token,
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { url: "https://evil.example/mcp" },
    );

    expect(evilHostMcp.status).toBe(403);

    // Owner revokes token -> immediate 401 on /mcp.
    const revokeResp = await app.request(`${PUBLIC}/api/mcp-tokens/${created.record.id}/revoke`, {
      method: "POST",
      headers: { Cookie: sessionCookie, Origin: PUBLIC },
    });

    expect(revokeResp.status).toBe(200);

    const revokedMcp = await mcpPost(
      app,
      created.token,
      { jsonrpc: "2.0", id: 2, method: "ping" },
      { url: `${PUBLIC}/mcp` },
    );

    expect(revokedMcp.status).toBe(401);
  });

  it("requires a valid Bearer token on /mcp in tailscale mode", async () => {
    const vault = await copyExampleVault({ git: true });
    const dataDir = await mkdtemp(join(tmpdir(), "brain-mcp-ts-"));
    const dbPath = join(dataDir, "app.db");

    const config = loadConfig({
      VAULT_PATH: vault.root,
      DATA_PATH: dataDir,
      HOST: "0.0.0.0",
      PUBLIC_URL: "https://brain.tail.ts.net",
      ALLOWED_USER: "owner@example.com",
    });

    const index = await VaultIndex.open(vault.root, {
      timezone: "UTC",
      checkRunner: { run: async () => [] },
    });

    const hub = new EventHub();
    const queue = new GitQueue({ root: vault.root, author: null, remote: null });
    const tasks = openTaskStore(dbPath);
    const study = openStudyStore(dbPath, { timezone: "UTC" });
    const tokens = openMcpTokenStore(dbPath);

    cleanups.push(async () => {
      tokens.close();
      tasks.close();
      study.close();
      index.close();
      await vault.cleanup();
      await rm(dataDir, { recursive: true, force: true });
    });

    const services = {
      config,
      index,
      hub,
      queue,
      tasks,
      study,
      mcpTokens: tokens,
      isRepository: true,
    };

    const app = createApp({
      config,
      index,
      hub,
      sync: queue,
      readLog,
      mcpRoutes: (routes) => registerMcpAppEndpoint(routes, services),
      register: (routes) => registerAppRoutes(routes, services),
    });

    const { token } = tokens.create({ name: "Tailnet client", allowPrivate: false });

    const withoutToken = await app.request("http://brain.tail.ts.net/mcp", {
      method: "POST",
      headers: {
        "Tailscale-User-Login": "owner@example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });

    expect(withoutToken.status).toBe(401);

    const withToken = await mcpPost(
      app,
      token,
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { url: "http://brain.tail.ts.net/mcp" },
    );

    expect(withToken.status).toBe(200);
  });
});

describe("MCP tools end-to-end", () => {
  it("manages task lists, tasks, optimistic locking, attachments, and SSE events", async () => {
    const h = await createLocalHarness();
    const { token } = h.tokens.create({ name: "Task agent", allowPrivate: false });
    const seenEvents: ServerEvent[] = [];
    const unsubscribe = h.hub.subscribe((event) => seenEvents.push(event));
    cleanups.push(async () => unsubscribe());

    // Create and rename a task list.
    const createdList = await callTool(h.app, token, "manage_task_list", {
      action: "create",
      name: "Work",
    });

    expect(createdList.isError).toBe(false);
    const listId = z.object({ list: z.object({ id: z.string() }) }).parse(createdList.data).list.id;

    const renamed = await callTool(h.app, token, "manage_task_list", {
      action: "rename",
      id: listId,
      name: "Ops",
    });

    expect(renamed.isError).toBe(false);

    const lists = await callTool(h.app, token, "list_task_lists");
    expect(
      z.object({ lists: z.array(z.object({ name: z.string() })) }).parse(lists.data).lists,
    ).toEqual([{ name: "Ops" }]);

    // Create a document and attach it to a new task.
    await seedCategory(h, "pc");

    const doc = await callTool(h.app, token, "create_document", {
      name: "Uptime Kuma.md",
      category: "pc",
      content: "# Uptime Kuma\n\nSetup steps.\n",
    });

    expect(doc.isError).toBe(false);
    const docPath = z.object({ path: z.string() }).parse(doc.data).path;
    expect(docPath).toMatch(/^documents\/pc\/uptime-kuma-[0-9a-f]{6}\.md$/);

    const createdTask = await callTool(h.app, token, "create_task", {
      title: "Configure Uptime Kuma",
      priority: "high",
      due: "2026-12-25",
      listId,
      attachments: [docPath],
    });

    expect(createdTask.isError).toBe(false);

    const task = z
      .object({
        task: z.object({
          id: z.string(),
          version: z.number(),
          done: z.boolean(),
          attachments: z.array(z.string()),
        }),
      })
      .parse(createdTask.data).task;

    expect(task.version).toBe(1);
    expect(task.attachments).toEqual([docPath]);

    // Update task with valid version, then verify stale version conflict.
    const completed = await callTool(h.app, token, "update_task", {
      id: task.id,
      version: 1,
      done: true,
      addAttachments: ["notes/about.md"],
    });

    expect(completed.isError).toBe(false);
    expect(
      z
        .object({
          task: z.object({
            version: z.number(),
            done: z.boolean(),
            attachments: z.array(z.string()),
          }),
        })
        .parse(completed.data).task,
    ).toEqual({
      version: 2,
      done: true,
      attachments: [docPath, "notes/about.md"],
    });

    const staleUpdate = await callTool(h.app, token, "update_task", {
      id: task.id,
      version: 1,
      title: "Stale write",
    });

    expect(staleUpdate.isError).toBe(true);
    expect(staleUpdate.text).toContain("conflict");

    // Filter tasks by attachment and done status.
    const filtered = await callTool(h.app, token, "list_tasks", {
      done: true,
      attachment: docPath,
    });

    expect(z.object({ total: z.number() }).parse(filtered.data).total).toBe(1);

    // Delete task with current version and verify SSE broadcasts fired.
    const deleted = await callTool(h.app, token, "delete_task", {
      id: task.id,
      version: 2,
    });

    expect(deleted.isError).toBe(false);
    expect(seenEvents.filter((event) => event.type === "tasks").length).toBeGreaterThanOrEqual(5);
  });

  it("tracks study subjects, sessions and goals, changing only what is passed", async () => {
    const h = await createLocalHarness();
    const { token } = h.tokens.create({ name: "Study agent", allowPrivate: false });
    const seenEvents: ServerEvent[] = [];
    const unsubscribe = h.hub.subscribe((event) => seenEvents.push(event));
    cleanups.push(async () => unsubscribe());
    const call = (name: string, args?: JsonObject) => callTool(h.app, token, name, args);

    const created = await call("manage_study_subject", {
      action: "create",
      name: "Botany",
      cfu: 6,
      weeklyMinutes: 300,
      exams: ["2027-02-10", "2027-01-20"],
    });

    const subject = z.object({ subject: z.object({ id: z.string() }) }).parse(created.data).subject;

    const renamed = await call("manage_study_subject", {
      action: "update",
      id: subject.id,
      name: "Plant biology",
    });

    expect(renamed.data).toEqual({
      subject: {
        id: subject.id,
        name: "Plant biology",
        color: "blue",
        cfu: 6,
        weeklyMinutes: 300,
        exams: ["2027-01-20", "2027-02-10"],
        archived: false,
      },
    });

    // The day defaults to today; an update keeps the note and the subject.
    const recorded = await call("manage_study_session", {
      action: "create",
      subjectId: subject.id,
      minutes: 45,
      note: "Chapter 2",
    });

    const session = z
      .object({ session: z.object({ id: z.string() }) })
      .parse(recorded.data).session;

    await call("manage_study_session", { action: "create", day: "2026-12-01", minutes: 30 });

    const longer = await call("manage_study_session", {
      action: "update",
      id: session.id,
      minutes: 60,
    });

    expect(longer.data).toMatchObject({
      session: { subjectId: subject.id, day: "2026-12-20", minutes: 60, note: "Chapter 2" },
    });

    const goals = await call("set_study_goals", { dailyMinutes: 90 });
    expect(goals.data).toEqual({ goals: { dailyMinutes: 90, weeklyMinutes: 1200 } });

    expect((await call("get_study", { limit: 1 })).data).toMatchObject({
      today: "2026-12-20",
      timer: null,
      goals: { dailyMinutes: 90 },
      sessions: [{ id: session.id }],
      total: 2,
      totalMinutes: 90,
    });
    expect((await call("get_study", { to: "2026-12-19" })).data).toMatchObject({
      total: 1,
      totalMinutes: 30,
    });
    expect(seenEvents.filter((event) => event.type === "study")).toHaveLength(6);

    // A mistake is an error and never a silent change.
    const failures: Array<[string, JsonObject, string]> = [
      ["manage_study_session", { action: "create", minutes: 5, subjectId: "gone" }, "not-found"],
      ["manage_study_session", { action: "create" }, "invalid-arguments"],
      ["manage_study_session", { action: "delete", id: "gone" }, "not-found"],
      ["manage_study_subject", { action: "update", name: "X" }, "invalid-arguments"],
      ["manage_study_subject", { action: "update", id: "gone", name: "X" }, "not-found"],
    ];

    for (const [name, args, code] of failures) {
      const failed = await call(name, args);
      expect(failed.isError).toBe(true);
      expect(failed.text).toContain(code);
    }

    expect(seenEvents.filter((event) => event.type === "study")).toHaveLength(6);

    // Deleting a subject keeps its time.
    await call("manage_study_subject", { action: "delete", id: subject.id });
    expect((await call("get_study", { subjectId: null })).data).toMatchObject({
      subjects: [],
      total: 2,
    });
    await call("manage_study_session", { action: "delete", id: session.id });
    expect((await call("get_study")).data).toMatchObject({ total: 1 });
  });

  it("creates, reads, updates, attaches documents with agent: commits and respects read-only paths", async () => {
    const h = await createLocalHarness();
    const { token } = h.tokens.create({ name: "Docs agent", allowPrivate: false });
    await seedCategory(h, "ops");

    const created = await callTool(h.app, token, "create_document", {
      name: "Backup Plan.md",
      category: "ops",
      content: "# Backup Plan\n\nInitial draft.\n",
    });

    expect(created.isError).toBe(false);

    const createdDoc = z
      .object({ path: z.string(), hash: z.string(), commit: z.string() })
      .parse(created.data);

    expect(createdDoc.path).toMatch(/^documents\/ops\/backup-plan-[0-9a-f]{6}\.md$/);

    // List and read documents.
    const listed = await callTool(h.app, token, "list_documents", { category: "ops" });
    expect(
      z.object({ documents: z.array(z.object({ path: z.string() })) }).parse(listed.data).documents,
    ).toEqual([{ path: createdDoc.path }, { path: "documents/ops/welcome.md" }]);

    const updated = await callTool(h.app, token, "update_document", {
      path: createdDoc.path,
      baseHash: createdDoc.hash,
      content: "# Backup Plan\n\nVerified nightly.\n",
    });

    expect(updated.isError).toBe(false);

    // update_document refuses paths outside documents/.
    const outsideDocs = await callTool(h.app, token, "update_document", {
      path: "notes/about.md",
      baseHash: "deadbeef",
      content: "nope",
    });

    expect(outsideDocs.isError).toBe(true);
    expect(outsideDocs.text).toContain("forbidden");

    // Attach document to a writable vault item's brain_documents frontmatter.
    const target = await callTool(h.app, token, "read_vault_item", {
      path: "reading/books/the-quiet-garden.md",
    });

    const targetHash = z.object({ hash: z.string() }).parse(target.data).hash;

    const attached = await callTool(h.app, token, "attach_document_to_item", {
      itemPath: "reading/books/the-quiet-garden.md",
      documentPath: createdDoc.path,
      baseHash: targetHash,
    });

    expect(attached.isError).toBe(false);

    const attachedData = z
      .object({ hash: z.string(), documents: z.array(z.string()), unchanged: z.boolean() })
      .parse(attached.data);

    expect(attachedData.documents).toEqual([createdDoc.path]);
    expect(attachedData.unchanged).toBe(false);

    // Read-only path is refused.
    const manifesto = await callTool(h.app, token, "read_vault_item", {
      path: "notes/manifesto.md",
    });

    const manifestoHash = z
      .object({ hash: z.string(), readonly: z.boolean() })
      .parse(manifesto.data);

    expect(manifestoHash.readonly).toBe(true);

    const readonlyAttempt = await callTool(h.app, token, "attach_document_to_item", {
      itemPath: "notes/manifesto.md",
      documentPath: createdDoc.path,
      baseHash: manifestoHash.hash,
    });

    expect(readonlyAttempt.isError).toBe(true);
    expect(readonlyAttempt.text).toContain("readonly");

    // Verify all vault commits use `agent:` prefix, are undoable, and contain no AI attribution.
    const commits = await readLog(h.vaultRoot, { limit: 5 });
    const agentCommits = commits.filter((entry) => entry.origin === "agent");
    expect(agentCommits.length).toBeGreaterThanOrEqual(3);
    expect(agentCommits.every((entry) => entry.undoable)).toBe(true);
    expect(agentCommits.every((entry) => entry.subject.startsWith("agent:"))).toBe(true);
    expect(JSON.stringify(agentCommits)).not.toMatch(/claude|openai|co-authored-by|gemini/i);
  });

  it("supports vault search, collection discovery, and internal issues with agent: commits", async () => {
    const h = await createLocalHarness();
    const { token } = h.tokens.create({ name: "Workflow agent", allowPrivate: false });

    // Collection discovery when query and collection are omitted.
    const collections = await callTool(h.app, token, "search_vault", {});
    expect(
      z.object({ collections: z.array(z.object({ name: z.string() })) }).parse(collections.data)
        .collections.length,
    ).toBeGreaterThan(0);

    // Search by query.
    const search = await callTool(h.app, token, "search_vault", { query: "sourdough" });
    expect(z.object({ total: z.number() }).parse(search.data).total).toBeGreaterThan(0);

    // Internal issues CRUD.
    const createdIssue = await callTool(h.app, token, "create_issue", {
      projectPath: "reading/books/the-quiet-garden.md",
      title: "Add reading notes summary",
      description: "Capture takeaways after chapter 4.",
      type: "improvement",
      priority: "normal",
    });

    expect(createdIssue.isError).toBe(false);

    const issue = z
      .object({ issue: z.object({ id: z.string(), hash: z.string(), status: z.string() }) })
      .parse(createdIssue.data).issue;

    const updatedIssue = await callTool(h.app, token, "update_issue", {
      id: issue.id,
      baseHash: issue.hash,
      status: "in-progress",
    });

    expect(updatedIssue.isError).toBe(false);
    expect(
      z.object({ issue: z.object({ status: z.string() }) }).parse(updatedIssue.data).issue.status,
    ).toBe("in-progress");

    const listedIssues = await callTool(h.app, token, "list_issues", {
      projectPath: "reading/books/the-quiet-garden.md",
    });

    expect(z.object({ total: z.number() }).parse(listedIssues.data).total).toBe(1);

    const commits = await readLog(h.vaultRoot, { limit: 2 });
    expect(commits[0]?.origin).toBe("agent");
    expect(commits[1]?.origin).toBe("agent");
  });

  it("strictly enforces per-token allowPrivate boundaries across vault items, tasks, and documents", async () => {
    const h = await createLocalHarness();
    const publicToken = h.tokens.create({ name: "Public client", allowPrivate: false }).token;
    const privateToken = h.tokens.create({ name: "Private client", allowPrivate: true }).token;

    // Public token cannot read private file journal/diary.md; private token can.
    const pubRead = await callTool(h.app, publicToken, "read_vault_item", {
      path: "journal/diary.md",
    });

    expect(pubRead.isError).toBe(true);
    expect(pubRead.text).toContain("not-found");

    const privRead = await callTool(h.app, privateToken, "read_vault_item", {
      path: "journal/diary.md",
    });

    expect(privRead.isError).toBe(false);
    expect(z.object({ private: z.boolean() }).parse(privRead.data).private).toBe(true);

    // Public token cannot create a document with private: true frontmatter.
    await seedCategory(h, "personal");
    await seedCategory(h, "ops");

    const pubPrivateDoc = await callTool(h.app, publicToken, "create_document", {
      name: "Secret Notes.md",
      category: "personal",
      content: "---\nprivate: true\n---\n\n# Secret\n",
    });

    expect(pubPrivateDoc.isError).toBe(true);

    expect(pubPrivateDoc.text).toContain("Show private");

    // Public token cannot mark an existing public document as private: true.
    const pubDoc = await callTool(h.app, publicToken, "create_document", {
      name: "Public Runbook.md",
      category: "ops",
      content: "# Public Runbook\n\nInitial.\n",
    });

    expect(pubDoc.isError).toBe(false);
    const pubDocData = z.object({ path: z.string(), hash: z.string() }).parse(pubDoc.data);

    const markPrivate = await callTool(h.app, publicToken, "update_document", {
      path: pubDocData.path,
      baseHash: pubDocData.hash,
      content: "---\nprivate: true\n---\n\n# Public Runbook\n",
    });

    expect(markPrivate.isError).toBe(true);
    expect(markPrivate.text).toContain("Show private");

    // Public token calling attach_document_to_item on a public item that already links a private
    // document must preserve the private link verbatim instead of overwriting it with `[[…]]`.
    const targetPrivBefore = await callTool(h.app, privateToken, "read_vault_item", {
      path: "reading/books/the-quiet-garden.md",
    });

    const targetPrivHash = z.object({ hash: z.string() }).parse(targetPrivBefore.data).hash;

    const attachedPrivate = await callTool(h.app, privateToken, "attach_document_to_item", {
      itemPath: "reading/books/the-quiet-garden.md",
      documentPath: "journal/diary.md",
      baseHash: targetPrivHash,
    });

    expect(attachedPrivate.isError).toBe(false);

    const targetPubView = await callTool(h.app, publicToken, "read_vault_item", {
      path: "reading/books/the-quiet-garden.md",
    });

    // Its hash covers a link this token cannot see, so there is none to pass on.
    const targetPubHash = z.object({ hash: z.null() }).parse(targetPubView.data).hash;

    const pubAttachOnItem = await callTool(h.app, publicToken, "attach_document_to_item", {
      itemPath: "reading/books/the-quiet-garden.md",
      documentPath: pubDocData.path,
      baseHash: targetPubHash,
    });

    expect(pubAttachOnItem.isError).toBe(false);

    const pubAttachResult = z
      .object({ hash: z.null(), documents: z.array(z.string()), unchanged: z.boolean() })
      .parse(pubAttachOnItem.data);

    // Public token only sees the public document in the response.
    expect(pubAttachResult.documents).toEqual([pubDocData.path]);
    expect(pubAttachResult.unchanged).toBe(false);

    // Public token cannot detach the hidden private document by its real path or redacted placeholder.
    for (const attemptPath of ["journal/diary.md", "…"]) {
      const detachAttempt = await callTool(h.app, publicToken, "attach_document_to_item", {
        itemPath: "reading/books/the-quiet-garden.md",
        documentPath: attemptPath,
        baseHash: pubAttachResult.hash,
        action: "detach",
      });

      expect(detachAttempt.isError).toBe(false);
      expect(z.object({ unchanged: z.boolean() }).parse(detachAttempt.data).unchanged).toBe(true);
    }

    // Private token verifies the real private link was preserved intact alongside the new public doc.
    const targetPrivAfter = await callTool(h.app, privateToken, "read_vault_item", {
      path: "reading/books/the-quiet-garden.md",
    });

    const brainDocsAfter = z
      .object({ fields: z.object({ brain_documents: z.array(z.string()) }) })
      .parse(targetPrivAfter.data).fields.brain_documents;

    expect(brainDocsAfter).toEqual(["[[journal/diary.md]]", `[[${pubDocData.path}]]`]);

    // Private token creates a task with both a public and a private attachment.
    const createdTask = await callTool(h.app, privateToken, "create_task", {
      title: "Review diary and notes",
      attachments: ["notes/about.md", "journal/diary.md"],
    });

    expect(createdTask.isError).toBe(false);
    const taskId = z.object({ task: z.object({ id: z.string() }) }).parse(createdTask.data).task.id;

    // Public token sees only the public attachment on that task.
    const pubTasks = await callTool(h.app, publicToken, "list_tasks");

    const pubTask = z
      .object({
        tasks: z.array(
          z.object({ id: z.string(), attachments: z.array(z.string()), version: z.number() }),
        ),
      })
      .parse(pubTasks.data)
      .tasks.find((entry) => entry.id === taskId);

    expect(pubTask?.attachments).toEqual(["notes/about.md"]);

    // Attaching a private path and attaching a nonexistent path produce the exact same `not-found`
    // error (no existence oracle).
    const blockedPrivateAttach = await callTool(h.app, publicToken, "create_task", {
      title: "Sneaky private attach",
      attachments: ["journal/diary.md"],
    });

    const missingAttach = await callTool(h.app, publicToken, "create_task", {
      title: "Missing attach",
      attachments: ["journal/does-not-exist.md"],
    });

    expect(blockedPrivateAttach.isError).toBe(true);
    expect(blockedPrivateAttach.text).toContain("not-found");
    expect(missingAttach.isError).toBe(true);
    expect(missingAttach.text).toContain("not-found");

    // Replacing `attachments` from a public token preserves hidden private attachments silently
    // without dropping them or revealing their existence.
    const safeReplace = await callTool(h.app, publicToken, "update_task", {
      id: taskId,
      version: 1,
      attachments: ["notes/garden-plan.md"],
    });

    expect(safeReplace.isError).toBe(false);
    expect(
      z
        .object({ task: z.object({ version: z.number(), attachments: z.array(z.string()) }) })
        .parse(safeReplace.data).task,
    ).toEqual({ version: 2, attachments: ["notes/garden-plan.md"] });

    // Calling removeAttachments with a hidden private path is a silent no-op and addAttachments works.
    const safeAddAndRemove = await callTool(h.app, publicToken, "update_task", {
      id: taskId,
      version: 2,
      addAttachments: ["notes/about.md"],
      removeAttachments: ["journal/diary.md"],
    });

    expect(safeAddAndRemove.isError).toBe(false);
    expect(
      z
        .object({ task: z.object({ attachments: z.array(z.string()) }) })
        .parse(safeAddAndRemove.data).task.attachments,
    ).toEqual(["notes/garden-plan.md", "notes/about.md"]);

    // Public token cannot delete a task that carries hidden private attachments.
    const blockedDelete = await callTool(h.app, publicToken, "delete_task", {
      id: taskId,
      version: 3,
    });

    expect(blockedDelete.isError).toBe(true);
    expect(blockedDelete.text).toContain("forbidden");

    // Private token confirms the hidden private attachment was preserved intact.
    const privTasks = await callTool(h.app, privateToken, "list_tasks");

    const privTask = z
      .object({ tasks: z.array(z.object({ id: z.string(), attachments: z.array(z.string()) })) })
      .parse(privTasks.data)
      .tasks.find((entry) => entry.id === taskId);

    expect(privTask?.attachments).toEqual([
      "journal/diary.md",
      "notes/garden-plan.md",
      "notes/about.md",
    ]);

    // Tasks imported from a private sourcePath are hidden completely from public tokens.
    const privateSourceTask = h.tasks.create(
      {
        title: "Private diary follow-up",
        notes: "Secret note",
        due: null,
        priority: "normal",
        listId: null,
      },
      "journal/diary.md",
    );

    const pubListWithPrivateSource = await callTool(h.app, publicToken, "list_tasks");

    expect(
      z
        .object({ tasks: z.array(z.object({ id: z.string() })) })
        .parse(pubListWithPrivateSource.data)
        .tasks.some((entry) => entry.id === privateSourceTask.id),
    ).toBe(false);

    const pubUpdatePrivateSource = await callTool(h.app, publicToken, "update_task", {
      id: privateSourceTask.id,
      version: 1,
      done: true,
    });

    expect(pubUpdatePrivateSource.isError).toBe(true);
    expect(pubUpdatePrivateSource.text).toContain("not-found");

    const pubDeletePrivateSource = await callTool(h.app, publicToken, "delete_task", {
      id: privateSourceTask.id,
      version: 1,
    });

    expect(pubDeletePrivateSource.isError).toBe(true);
    expect(pubDeletePrivateSource.text).toContain("conflict");

    const privListWithPrivateSource = await callTool(h.app, privateToken, "list_tasks");

    expect(
      z
        .object({ tasks: z.array(z.object({ id: z.string() })) })
        .parse(privListWithPrivateSource.data)
        .tasks.some((entry) => entry.id === privateSourceTask.id),
    ).toBe(true);
  });
});

const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");
const BOOK = "reading/books/the-quiet-garden.md";

const names = (text: string) => [...text.matchAll(/"name": "(\w+)"/g)].map((match) => match[1]);

const issueFile = (title: string, body: string) =>
  `---\nid: ${hashOf(title).slice(0, 8)}\nproject: ${BOOK}\ntitle: ${title}\n---\n\n${body}\n`;

async function publicClient() {
  const h = await createLocalHarness();
  const { token } = h.tokens.create({ name: "Public client", allowPrivate: false });
  const owner = h.tokens.create({ name: "Private client", allowPrivate: true }).token;

  const write = async (path: string, content: string) => {
    await mkdir(join(h.vaultRoot, path, ".."), { recursive: true });
    await writeFile(join(h.vaultRoot, path), content);
    await h.index.reload([path]);
  };

  const call = (name: string, args: JsonObject = {}) => callTool(h.app, token, name, args);
  const ownerCall = (name: string, args: JsonObject = {}) => callTool(h.app, owner, name, args);

  return { h, write, call, ownerCall };
}

describe("what a token without private access can learn", () => {
  it("hides private text, titles and links in issues, and refuses edits over them", async () => {
    const { h, write, call, ownerCall } = await publicClient();
    await write(".brain/issues/a/open.md", issueFile("Open", "Nothing hidden."));
    await write(".brain/issues/a/links.md", issueFile("Links", "Ask [[jonas-weber]]."));
    await write(".brain/issues/a/fire-bob.md", issueFile("Fire Bob # [private]", "Soon."));
    await write(".brain/issues/a/call-jonas.md", issueFile('"Call [[jonas-weber]]"', "Soon."));
    await write(".brain/issues/a/lost.md", "---\nproject: gone-project\ntitle: Lost\n---\n");
    await write(".brain/issues/a/unnamed-bob.md", `---\nproject: ${BOOK}\n---\n# Bob [private]\n`);

    const listed = await call("list_issues");
    expect(listed.text).not.toMatch(/bob|jonas|lost|gone/i);

    const { issues } = z
      .object({
        issues: z.array(
          z.object({
            id: z.string(),
            title: z.string(),
            description: z.string(),
            hash: z.string().nullable(),
          }),
        ),
      })
      .parse(listed.data);

    const byTitle = new Map(issues.map((issue) => [issue.title, issue]));
    expect([...byTitle.keys()].toSorted()).toEqual(["Call …", "Hidden title", "Links", "Open"]);
    expect(byTitle.get("Open")?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(byTitle.get("Links")).toMatchObject({ description: "Ask ….", hash: null });

    // The refusal is the same for a right guess of the hidden text and for a wrong one.
    for (const [title, content] of [
      ["Links", issueFile("Links", "Ask [[jonas-weber]].")],
      ["Links", "wrong"],
      ["Hidden title", issueFile("Fire Bob # [private]", "Soon.")],
    ] as const) {
      const refused = await call("update_issue", {
        id: byTitle.get(title)?.id ?? "",
        baseHash: hashOf(content),
        status: "done",
      });

      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("Part of this issue is hidden");
    }

    expect(await readFile(join(h.vaultRoot, ".brain/issues/a/links.md"), "utf8")).toContain(
      "[[jonas-weber]]",
    );
    expect(z.object({ total: z.number() }).parse((await ownerCall("list_issues")).data).total).toBe(
      6,
    );
  });

  it("hides private text in study subjects and session notes", async () => {
    const { h, call } = await publicClient();

    const subject = h.study.saveSubject({ name: "Thesis with [[jonas-weber]]", color: "blue" });

    if (!subject) throw new Error("no subject");

    const session = h.study.saveSession({
      subjectId: subject.id,
      day: "2026-12-01",
      minutes: 30,
      mode: "manual",
      note: "Outline\nGrade 4417 [private]",
    });

    if (!session) throw new Error("no session");

    const read = await call("get_study");
    expect(read.text).not.toMatch(/jonas|4417/);
    expect(read.data).toMatchObject({
      subjects: [{ name: "Thesis with …" }],
      sessions: [{ note: "Outline\n" }],
    });

    const rename = await call("manage_study_subject", {
      action: "update",
      id: subject.id,
      name: "Thesis",
    });

    expect(rename.text).toContain("forbidden");

    const renote = await call("manage_study_session", {
      action: "update",
      id: session.id,
      note: "Outline",
    });

    expect(renote.text).toContain("forbidden");

    const longer = await call("manage_study_session", {
      action: "update",
      id: session.id,
      minutes: 40,
    });

    expect(longer.isError).toBe(false);
    expect(longer.text).not.toMatch(/4417/);
    expect(h.study.state().sessions[0]?.note).toBe("Outline\nGrade 4417 [private]");
  });

  it("hides private text in tasks, and tasks made from something private", async () => {
    const { h, call } = await publicClient();
    const base = { due: null, priority: "normal", listId: null } as const;
    const secret = h.tasks.create({ ...base, title: "Sue them", notes: "" }, null, false, true);

    const partly = h.tasks.create({
      ...base,
      title: "Visit [[jonas-weber]]",
      notes: "Bring bread\nDoor code 4417 [private]",
    });

    h.tasks.create({ ...base, title: "Door code 4417 [private]", notes: "" });

    const listed = await call("list_tasks");
    expect(listed.text).not.toMatch(/jonas|4417|Sue them/);

    const { tasks } = z
      .object({ tasks: z.array(z.object({ title: z.string(), notes: z.string() })) })
      .parse(listed.data);

    expect(tasks.map(({ title, notes }) => [title, notes])).toEqual(
      expect.arrayContaining([
        ["Visit …", "Bring bread\n"],
        ["Hidden title", ""],
      ]),
    );
    expect(tasks).toHaveLength(2);
    expect((await call("list_tasks", { query: "jonas" })).data).toMatchObject({ total: 0 });

    const change = (id: string) => call("update_task", { id, version: 1, notes: "Bring bread" });
    expect((await change(secret.id)).text).toContain("not-found");
    expect((await change(partly.id)).text).toContain("forbidden");
    expect((await call("delete_task", { id: secret.id, version: 1 })).text).toContain("conflict");
    expect((await call("delete_task", { id: partly.id, version: 1 })).text).toContain("forbidden");
    expect(h.tasks.list().find((task) => task.id === partly.id)?.notes).toContain("4417");
  });

  it("hides the task of an issue that became private after the conversion", async () => {
    const { h, write, call, ownerCall } = await publicClient();
    const base = { notes: "", due: null, priority: "normal", listId: null } as const;
    await write("clients/quiet.md", "---\nprivate: true\n---\n# Quiet\n");
    await write("clients/loud.md", "# Loud\n");

    // As an older version left them: a row with private = 0, and an issue that points at it.
    const convert = async (title: string, frontmatter: string, body = "") => {
      const task = h.tasks.create({ ...base, title });
      await write(
        `.brain/issues/a/${title.toLowerCase()}.md`,
        `---\ntitle: ${title}\ntaskId: ${task.id}\n${frontmatter}\n---\n${body}\n`,
      );

      return task;
    };

    const open = await convert("Open", `project: ${BOOK}`);
    const quiet = await convert("Quiet", "project: clients/quiet.md");
    const partly = await convert("Partly", `project: ${BOOK}`, "Code 4417 [private]");
    const broken = await convert("Broken", `project: ${BOOK}\nstatus: [unclosed`);
    const later = await convert("Later", "project: clients/loud.md");
    expect(h.tasks.list().every((task) => task.private === false)).toBe(true);

    const listed = async () => {
      const { data } = await call("list_tasks");
      const { tasks } = z.object({ tasks: z.array(z.object({ title: z.string() })) }).parse(data);

      return tasks.map((task) => task.title).toSorted();
    };

    expect(await listed()).toEqual(["Later", "Open"]);
    await write("clients/loud.md", "---\nprivate: true\n---\n# Loud\n");
    expect(await listed()).toEqual(["Open"]);

    for (const { id } of [quiet, partly, broken, later]) {
      expect((await call("update_task", { id, version: 1, done: true })).text).toContain(
        "not-found",
      );
      expect((await call("delete_task", { id, version: 1 })).text).toContain("conflict");
    }

    expect((await call("update_task", { id: open.id, version: 1, done: true })).isError).toBe(
      false,
    );
    expect((await ownerCall("list_tasks")).data).toMatchObject({ total: 5 });
  });

  it("gives a new issue a file name that does not tell whether the name is taken", async () => {
    const { write, call } = await publicClient();
    await write(
      ".brain/issues/the-quiet-garden/hidden.md",
      `---\nproject: ${BOOK}\nprivate: true\n---\n`,
    );

    for (const title of ["Hidden", "Free"]) {
      const created = await call("create_issue", { projectPath: BOOK, title });
      expect(created.isError).toBe(false);
      expect(created.text).toMatch(
        new RegExp(`the-quiet-garden/${title.toLowerCase()}-[0-9a-f]{6}\\.md`),
      );
    }
  });

  it("does not name a hidden document that an item links to, also one that is gone", async () => {
    const { h, write, call } = await publicClient();
    await write("documents/hr/severance.md", "---\nprivate: true\n---\n# Severance\n");
    await write(
      "notes/target.md",
      '---\nbrain_documents: ["[[severance]]", "[[never-was]]", "[[notes/about.md]]"]\n---\n# Target\n',
    );
    await unlink(join(h.vaultRoot, "documents/hr/severance.md"));
    await h.index.reload(["documents/hr/severance.md"]);

    const detach = (documentPath: string) =>
      call("attach_document_to_item", {
        itemPath: "notes/target.md",
        documentPath,
        baseHash: null,
        action: "detach",
      });

    for (const path of ["severance", "never-was", "documents/hr/severance.md"]) {
      const result = await detach(path);
      expect(result.data).toMatchObject({ documents: ["notes/about.md"], unchanged: true });
      expect(result.text).not.toMatch(/severance|never-was/);
    }

    expect((await detach("notes/about.md")).data).toMatchObject({ documents: [], hash: null });
    expect(await readFile(join(h.vaultRoot, "notes/target.md"), "utf8")).toMatch(
      /\[\[severance\]\][^]*\[\[never-was\]\]/,
    );
  });

  it("cannot tell a hidden name from one that does not exist", async () => {
    const { write, call } = await publicClient();

    const look = async (name: string) => {
      await write("documents/pc/probe.md", `# Probe\n\nZebra [[${name}]]\n`);

      const results = await Promise.all([
        call("read_vault_item", { path: "documents/pc/probe.md" }),
        call("search_vault", { query: "zebra" }),
        call("search_vault", { query: name }),
        call("update_document", {
          path: "documents/pc/probe.md",
          baseHash: hashOf(`# Probe\n\nZebra [[${name}]]\n`),
          content: "# Probe\n",
        }),
      ]);

      return results.map((result) => result.text);
    };

    const hidden = await look("jonas-weber");
    expect(hidden).toEqual(await look("zzqx-vvkp"));
    expect(hidden[0]).toContain("Zebra …");
    expect((await look("marta-quiroga"))[0]).toContain("[[marta-quiroga]]");
  });

  it("does not list a collection without visible items, private or empty", async () => {
    const { h, write, call, ownerCall } = await publicClient();
    await write("clients/acme.md", "---\nprivate: true\n---\n# Acme\n");

    const schema = z
      .object({ collections: z.record(z.string(), z.json()) })
      .loose()
      .parse(JSON.parse(await readFile(join(h.vaultRoot, ".brain/schema.json"), "utf8")));

    schema.collections.clients = {};
    schema.collections.vacant = {};
    await write(".brain/schema.json", JSON.stringify(schema));

    expect(names((await ownerCall("search_vault")).text)).toEqual(
      expect.arrayContaining(["clients", "vacant", "books"]),
    );

    const listed = names((await call("search_vault")).text);
    expect(listed).toContain("books");
    expect(listed).not.toContain("clients");
    expect(listed).not.toContain("vacant");

    const unknown = (await call("search_vault", { collection: "missing" })).text;
    expect((await call("search_vault", { collection: "clients" })).text).toBe(unknown);
    expect((await call("search_vault", { collection: "vacant" })).text).toBe(unknown);
  });

  it("does not return or compare the hash of a file with hidden lines", async () => {
    const { write, call, ownerCall } = await publicClient();
    const path = "documents/pc/router.md";
    const content = "# Router\n\nIn the hall.\nPIN 4417 [private]\n";
    await write(path, content);

    const read = await call("read_vault_item", { path });
    expect(read.data).toMatchObject({ hash: null, source: null });
    expect((await ownerCall("read_vault_item", { path })).data).toMatchObject({
      hash: hashOf(content),
    });

    const replace = (baseHash: string) =>
      call("update_document", { path, baseHash, content: "# Router\n" });

    const right = await replace(hashOf(content));
    expect(right.isError).toBe(true);
    expect((await replace("wrong")).text).toBe(right.text);

    const attach = (baseHash: string | null) =>
      call("attach_document_to_item", { itemPath: path, documentPath: "notes/about.md", baseHash });

    expect((await attach(hashOf(content))).text).toBe((await attach("wrong")).text);
    expect((await attach(null)).data).toMatchObject({ hash: null, documents: ["notes/about.md"] });

    // A file it reads in full still needs its hash.
    await write("documents/pc/plain.md", "# Plain\n");
    expect((await call("read_vault_item", { path: "documents/pc/plain.md" })).data).toMatchObject({
      hash: hashOf("# Plain\n"),
    });
    expect(
      (
        await call("attach_document_to_item", {
          itemPath: "documents/pc/plain.md",
          documentPath: "notes/about.md",
          baseHash: null,
        })
      ).text,
    ).toContain("conflict");
  });

  it("refuses a document over the size limit", async () => {
    const { call } = await publicClient();

    const result = await call("update_document", {
      path: "documents/pc/big.md",
      baseHash: "x",
      content: "a".repeat(512 * 1024 + 1),
    });

    expect(result.text).toContain("invalid-arguments");
  });
});

it("lets a read-only token call only the tools that change nothing", async () => {
  const h = await createLocalHarness();
  const { token } = h.tokens.create({ name: "Reader", allowPrivate: true, readOnly: true });
  expect(h.tokens.list()[0]).toMatchObject({ readOnly: true, allowPrivate: true });
  h.tasks.create({ title: "Kept", notes: "", due: null, priority: "normal", listId: null });

  const response = await mcpPost(h.app, token, { jsonrpc: "2.0", id: 1, method: "tools/list" });

  const { tools } = z
    .object({ tools: z.array(z.object({ name: z.string() })) })
    .parse(RpcResponseSchema.parse(await response.json()).result);

  expect(tools.map((tool) => tool.name).toSorted()).toEqual([
    "get_study",
    "list_documents",
    "list_issues",
    "list_task_lists",
    "list_tasks",
    "read_vault_item",
    "search_vault",
  ]);

  for (const name of [
    "manage_task_list",
    "create_task",
    "update_task",
    "delete_task",
    "create_document",
    "update_document",
    "attach_document_to_item",
    "create_issue",
    "update_issue",
  ])
    expect((await callTool(h.app, token, name)).text).toContain("read-only");

  expect((await callTool(h.app, token, "list_tasks")).data).toMatchObject({ total: 1 });
});
