import { expect, it } from "vite-plus/test";
import { loadConfig } from "../../src/config.ts";
import { EventHub } from "../../src/events/hub.ts";
import { readLog } from "../../src/git/log.ts";
import { createApp } from "../../src/http/app.ts";
import { registerShareRoutes } from "../../src/http/share.ts";
import { registerTaskRoutes } from "../../src/http/routes/tasks.ts";
import { openTaskStore } from "../../src/tasks/store.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { localSyncStatus } from "../../src/sync/status.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

it("refuses cross-origin writes for JSON and simple bodies and sends security headers", async () => {
  const vault = await copyExampleVault();

  const index = await VaultIndex.open(vault.root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  let writes = 0;

  const app = createApp({
    config: loadConfig({ VAULT_PATH: vault.root }),
    index,
    hub: new EventHub(),
    sync: localSyncStatus(false),
    readLog,
    register(routes) {
      routes.post("/api/probe", (c) => {
        writes++;

        return c.json({ ok: true });
      });
    },
  });

  try {
    for (const contentType of [
      "application/json",
      "text/plain",
      "application/x-www-form-urlencoded",
    ]) {
      const result = await app.request("/api/probe", {
        method: "POST",
        headers: { Origin: "https://evil.example", "Content-Type": contentType },
        body: "{}",
      });

      expect(result.status).toBe(403);
    }

    expect(
      (
        await app.request("/api/probe", {
          method: "POST",
          headers: { "Sec-Fetch-Site": "cross-site" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await app.request("/api/probe", { method: "POST", headers: { Origin: "null" } })).status,
    ).toBe(403);
    expect(writes).toBe(0);
    expect(
      (await app.request("/api/probe", { method: "POST", headers: { Origin: "http://localhost" } }))
        .status,
    ).toBe(200);
    expect(writes).toBe(1);
    const response = await app.request("/api/meta");
    expect(response.headers.get("Content-Security-Policy")).toContain("img-src 'self' data:");
    expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect((await app.request("http://evil.example/api/meta")).status).toBe(403);
    expect((await app.request("/api/changes?path=/etc/passwd")).status).toBe(400);
    expect((await app.request(`/api/search?q=${"a".repeat(201)}`)).status).toBe(400);
    expect(
      (await app.request("/api/probe", { method: "POST", body: "x".repeat(2 * 1024 * 1024 + 1) }))
        .status,
    ).toBe(413);
  } finally {
    index.close();
    await vault.cleanup();
  }
});

it("requires authentication for a non-loopback bind and validates PUBLIC_URL outside oidc", () => {
  expect(() => loadConfig({ VAULT_PATH: "/tmp", HOST: "0.0.0.0" })).toThrow(
    "not a loopback address",
  );
  expect(() => loadConfig({ VAULT_PATH: "/tmp", PUBLIC_URL: "not-a-url" })).toThrow(
    "Invalid configuration",
  );
  expect(
    loadConfig({
      VAULT_PATH: "/tmp",
      HOST: "0.0.0.0",
      ALLOWED_USER: "user@example.test",
      PUBLIC_URL: "https://brain.test",
    }).host,
  ).toBe("0.0.0.0");
});

it("accepts same-origin writes behind Tailscale Serve, which forwards HTTPS as plain HTTP", async () => {
  const vault = await copyExampleVault();

  const index = await VaultIndex.open(vault.root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  const app = createApp({
    config: loadConfig({
      VAULT_PATH: vault.root,
      HOST: "0.0.0.0",
      ALLOWED_USER: "ada@example.test",
      PUBLIC_URL: "https://brain.tail1234.ts.net",
    }),
    index,
    hub: new EventHub(),
    sync: localSyncStatus(false),
    readLog,
    register(routes) {
      routes.post("/api/probe", (c) => c.json({ ok: true }));
    },
  });

  const headers = {
    "Tailscale-User-Login": "ada@example.test",
    "X-Forwarded-Proto": "https",
    "Sec-Fetch-Site": "same-origin",
  };

  try {
    const same = await app.request("http://brain.tail1234.ts.net/api/probe", {
      method: "POST",
      headers: { ...headers, Origin: "https://brain.tail1234.ts.net" },
    });

    const other = await app.request("http://brain.tail1234.ts.net/api/probe", {
      method: "POST",
      headers: { ...headers, Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" },
    });

    expect(same.status).toBe(200);
    expect(other.status).toBe(403);

    // DNS rebinding: evil.example now resolves to the published 127.0.0.1 port, so its page is same-origin
    // with the server and can set any header. Nothing it sends may be believed.
    for (const [path, method] of [
      ["/api/meta", "GET"],
      ["/api/probe", "POST"],
      ["/mcp", "POST"],
    ] as const) {
      const rebound = await app.request(`http://evil.example${path}`, {
        method,
        headers: { ...headers, Origin: "https://evil.example" },
      });

      expect(rebound.status).toBe(403);
    }

    for (const host of ["127.0.0.1:3000", "localhost:3000"])
      expect((await app.request(`http://${host}/api/meta`, { headers })).status).toBe(403);

    const loopback = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
    expect((await app.request("http://127.0.0.1:3000/api/health", {}, loopback)).status).toBe(200);
  } finally {
    index.close();
    await vault.cleanup();
  }
});

it("serves the isolated guest page without granting access to the owner API", async () => {
  const vault = await copyExampleVault();
  const store = openTaskStore(":memory:");
  const hub = new EventHub();

  const index = await VaultIndex.open(vault.root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  try {
    const app = createApp({
      config: loadConfig({
        VAULT_PATH: vault.root,
        ALLOWED_USER: "owner@example.com",
        PUBLIC_URL: "https://brain.test",
      }),
      index,
      hub,
      sync: localSyncStatus(false),
      readLog,
      guestRoutes: (routes) => registerShareRoutes(routes, store, hub),
      register: (routes) => registerTaskRoutes(routes, store, hub),
    });

    const page = await app.request("https://brain.test/share");
    expect(page.status).toBe(200);
    expect(await page.text()).not.toContain('nonce="undefined"');
    expect((await app.request("https://brain.test/share/app.js")).status).toBe(200);
    expect((await app.request("https://brain.test/api/tasks")).status).toBe(401);
    expect(
      (
        await app.request("https://brain.test/share/task", {
          method: "POST",
          headers: { Origin: "https://other.example" },
        })
      ).status,
    ).toBe(403);
  } finally {
    store.close();
    index.close();
    await vault.cleanup();
  }
});
