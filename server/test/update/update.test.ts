import { chmod, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ApiErrorSchema,
  UPDATER_MAX_STATUS_BYTES,
  UPDATER_REQUEST_FILENAME,
  UPDATER_STATUS_FILENAME,
  UpdateRequestMarkerSchema,
  UpdateRequestResultSchema,
  UpdateStatusSchema,
} from "@brain/shared";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { createOidcProvider } from "../../src/auth/oidc.ts";
import { SessionStore } from "../../src/auth/sessions.ts";
import { loadConfig, type Config } from "../../src/config.ts";
import { EventHub } from "../../src/events/hub.ts";
import { readLog } from "../../src/git/log.ts";
import { GitQueue } from "../../src/git/queue.ts";
import { createApp } from "../../src/http/app.ts";
import { assignments } from "../../src/http/assignments.ts";
import { registerAppRoutes } from "../../src/http/routes/all.ts";
import { registerUpdateRoutes } from "../../src/http/routes/update.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { localSyncStatus } from "../../src/sync/status.ts";
import { openTaskStore } from "../../src/tasks/store.ts";
import { createUpdateService } from "../../src/update/service.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);

  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();

    if (dir) {
      await chmod(dir, 0o700).catch(() => {});
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("updater configuration", () => {
  it("defaults safely to disabled when updater directories are unset", () => {
    const config = loadConfig({ VAULT_PATH: "/tmp/vault" });

    expect(config.updater).toBeNull();
    expect(config.revision).toBeNull();
  });

  it("validates separate normalized absolute directories and optional revision", () => {
    const config = loadConfig({
      VAULT_PATH: "/tmp/vault",
      UPDATER_STATUS_DIR: "/run/brain-updater/status",
      UPDATER_REQUEST_DIR: "/run/brain-updater/requests",
      BRAIN_REVISION: "cffce9e1234567890abcdef",
    });

    expect(config.updater).toEqual({
      statusDir: "/run/brain-updater/status",
      requestDir: "/run/brain-updater/requests",
    });
    expect(config.revision).toBe("cffce9e1234567890abcdef");

    const siblingPrefix = loadConfig({
      VAULT_PATH: "/tmp/vault",
      UPDATER_STATUS_DIR: "/run/brain/status",
      UPDATER_REQUEST_DIR: "/run/brain/status-requests",
    });

    expect(siblingPrefix.updater).toEqual({
      statusDir: "/run/brain/status",
      requestDir: "/run/brain/status-requests",
    });
  });

  it("rejects partial, relative, traversing, root, identical, or overlapping directories", () => {
    expect(() =>
      loadConfig({ VAULT_PATH: "/tmp/vault", UPDATER_STATUS_DIR: "/run/updater/status" }),
    ).toThrow("Set both UPDATER_STATUS_DIR and UPDATER_REQUEST_DIR");

    expect(() =>
      loadConfig({ VAULT_PATH: "/tmp/vault", UPDATER_REQUEST_DIR: "/run/updater/requests" }),
    ).toThrow("Set both UPDATER_STATUS_DIR and UPDATER_REQUEST_DIR");

    expect(() =>
      loadConfig({
        VAULT_PATH: "/tmp/vault",
        UPDATER_STATUS_DIR: "./status",
        UPDATER_REQUEST_DIR: "/run/updater/requests",
      }),
    ).toThrow("normalized absolute directory path");

    expect(() =>
      loadConfig({
        VAULT_PATH: "/tmp/vault",
        UPDATER_STATUS_DIR: "/run/updater/../status",
        UPDATER_REQUEST_DIR: "/run/updater/requests",
      }),
    ).toThrow("normalized absolute directory path");

    expect(() =>
      loadConfig({
        VAULT_PATH: "/tmp/vault",
        UPDATER_STATUS_DIR: "/",
        UPDATER_REQUEST_DIR: "/run/updater/requests",
      }),
    ).toThrow("must not be the root directory");

    expect(() =>
      loadConfig({
        VAULT_PATH: "/tmp/vault",
        UPDATER_STATUS_DIR: "/run/updater/shared",
        UPDATER_REQUEST_DIR: "/run/updater/shared",
      }),
    ).toThrow("separate, non-overlapping directories");

    expect(() =>
      loadConfig({
        VAULT_PATH: "/tmp/vault",
        UPDATER_STATUS_DIR: "/run/updater",
        UPDATER_REQUEST_DIR: "/run/updater/requests",
      }),
    ).toThrow("separate, non-overlapping directories");

    expect(() =>
      loadConfig({
        VAULT_PATH: "/tmp/vault",
        UPDATER_STATUS_DIR: "/run/updater/status/nested",
        UPDATER_REQUEST_DIR: "/run/updater/status",
      }),
    ).toThrow("separate, non-overlapping directories");

    expect(() =>
      loadConfig({ VAULT_PATH: "/tmp/vault", BRAIN_REVISION: "bad/revision name" }),
    ).toThrow("BRAIN_REVISION");
  });
});

describe("update filesystem handshake service", () => {
  it("reads validated host status, respects BRAIN_REVISION precedence, and handles missing status", async () => {
    const statusDir = await makeTempDir("brain-upd-status-");
    const requestDir = await makeTempDir("brain-upd-req-");

    const service = createUpdateService({
      updater: { statusDir, requestDir },
      revision: null,
      canRequest: true,
      log: () => {},
    });

    expect(await service.getStatus()).toEqual({
      configured: true,
      canRequest: true,
      state: "idle",
      runningRevision: null,
      targetRevision: null,
      releaseBranch: null,
      lastCheckedAt: null,
      lastOutcome: null,
      lastOutcomeAt: null,
      lastMessage: null,
      pendingRequest: null,
      statusError: null,
    });

    await writeFile(
      join(statusDir, UPDATER_STATUS_FILENAME),
      JSON.stringify({
        schemaVersion: 1,
        state: "idle",
        runningRevision: "abc1234567890",
        releaseBranch: "main",
        lastCheckedAt: "2026-12-20T20:00:00.000Z",
        lastOutcome: "up-to-date",
        lastOutcomeAt: "2026-12-20T20:00:02.000Z",
        lastMessage: "Already on latest CI-passing commit.",
        extraHostSecret: "must-not-leak",
      }),
    );

    const parsed = await service.getStatus();
    expect(parsed).toMatchObject({
      configured: true,
      state: "idle",
      runningRevision: "abc1234567890",
      releaseBranch: "main",
      lastOutcome: "up-to-date",
      lastMessage: "Already on latest CI-passing commit.",
      statusError: null,
    });
    expect(JSON.stringify(parsed)).not.toContain("must-not-leak");

    const withBuildRevision = createUpdateService({
      updater: { statusDir, requestDir },
      revision: "deadbeef12345",
      canRequest: true,
      log: () => {},
    });

    expect((await withBuildRevision.getStatus()).runningRevision).toBe("deadbeef12345");
  });

  it("rejects oversized, symlinked, and malformed status files without leaking paths", async () => {
    const statusDir = await makeTempDir("brain-upd-status-");
    const requestDir = await makeTempDir("brain-upd-req-");
    const outsideDir = await makeTempDir("brain-upd-outside-");
    const statusPath = join(statusDir, UPDATER_STATUS_FILENAME);

    const service = createUpdateService({
      updater: { statusDir, requestDir },
      revision: "1234567",
      canRequest: true,
      log: () => {},
    });

    // Oversized file (> 16 KiB)
    await writeFile(statusPath, " ".repeat(UPDATER_MAX_STATUS_BYTES + 10));
    const oversized = await service.getStatus();
    expect(oversized.state).toBe("error");
    expect(oversized.statusError).toContain("size limit");
    expect(oversized.statusError).not.toContain(statusDir);
    expect(oversized.runningRevision).toBe("1234567");

    // Malformed schema / control characters
    await writeFile(
      statusPath,
      JSON.stringify({
        schemaVersion: 1,
        state: "idle",
        lastMessage: "line1\nline2",
      }),
    );
    const controlChars = await service.getStatus();
    expect(controlChars.state).toBe("error");
    expect(controlChars.statusError).toBe("Updater status file is invalid");

    // Symlink attack
    await rm(statusPath);
    const outsideFile = join(outsideDir, "secret.json");
    await writeFile(outsideFile, JSON.stringify({ schemaVersion: 1, state: "idle" }));
    await symlink(outsideFile, statusPath);

    const linked = await service.getStatus();
    expect(linked.state).toBe("error");
    expect(linked.statusError).toContain("symlink");
    expect(linked.statusError).not.toContain(outsideDir);
  });

  it("writes one atomic parameterless marker, coalesces concurrent requests, and leaves no temp files", async () => {
    const statusDir = await makeTempDir("brain-upd-status-");
    const requestDir = await makeTempDir("brain-upd-req-");
    const fixed = new Date("2026-12-20T21:45:00.000Z");

    const service = createUpdateService({
      updater: { statusDir, requestDir },
      revision: "cffce9e",
      canRequest: true,
      now: () => fixed,
      log: () => {},
    });

    const concurrent = await Promise.all(Array.from({ length: 8 }, () => service.requestUpdate()));

    const okResults = concurrent.flatMap((entry) => (entry.ok ? [entry.result] : []));
    expect(okResults).toHaveLength(8);
    expect(
      okResults.filter((entry) => !entry.coalesced && entry.outcome === "queued"),
    ).toHaveLength(1);
    expect(
      okResults.filter((entry) => entry.coalesced && entry.outcome === "coalesced"),
    ).toHaveLength(7);

    const requestIds = new Set(okResults.map((entry) => entry.requestId));
    expect(requestIds.size).toBe(1);

    // Only one marker file, no leftover .tmp files, mode 0640 (no world access)
    const files = await readdir(requestDir);
    expect(files).toEqual([UPDATER_REQUEST_FILENAME]);

    const requestPath = join(requestDir, UPDATER_REQUEST_FILENAME);
    const info = await stat(requestPath);
    expect(info.mode & 0o007).toBe(0);

    const marker = UpdateRequestMarkerSchema.parse(JSON.parse(await readFile(requestPath, "utf8")));
    expect(marker).toEqual({
      schemaVersion: 1,
      requestId: okResults[0]?.requestId,
      requestedAt: "2026-12-20T21:45:00.000Z",
    });

    // Sequential click while marker still pending coalesces cleanly
    const second = await service.requestUpdate();
    expect(second.ok).toBe(true);

    if (second.ok) {
      expect(second.result.outcome).toBe("coalesced");
      expect(second.result.coalesced).toBe(true);
      expect(second.result.requestId).toBe(marker.requestId);
      expect(second.result.status.state).toBe("requested");
    }
  });

  it("coalesces without writing a marker while the host is checking or updating", async () => {
    const statusDir = await makeTempDir("brain-upd-status-");
    const requestDir = await makeTempDir("brain-upd-req-");

    await writeFile(
      join(statusDir, UPDATER_STATUS_FILENAME),
      JSON.stringify({
        schemaVersion: 1,
        state: "updating",
        runningRevision: "1111111",
        targetRevision: "2222222",
      }),
    );

    const service = createUpdateService({
      updater: { statusDir, requestDir },
      revision: "1111111",
      canRequest: true,
      log: () => {},
    });

    const outcome = await service.requestUpdate();
    expect(outcome.ok).toBe(true);

    if (outcome.ok) {
      expect(outcome.result.outcome).toBe("in-progress");
      expect(outcome.result.coalesced).toBe(true);
      expect(outcome.result.requestId).toBeNull();
      expect(outcome.result.status.state).toBe("updating");
    }

    expect(await readdir(requestDir)).toEqual([]);
  });

  it("refuses to overwrite a symlink at request.json and handles unwritable request directories", async () => {
    const statusDir = await makeTempDir("brain-upd-status-");
    const requestDir = await makeTempDir("brain-upd-req-");
    const outsideDir = await makeTempDir("brain-upd-outside-");
    const target = join(outsideDir, "untouched");
    await writeFile(target, "original");
    await symlink(target, join(requestDir, UPDATER_REQUEST_FILENAME));

    const service = createUpdateService({
      updater: { statusDir, requestDir },
      revision: null,
      canRequest: true,
      log: () => {},
    });

    const linked = await service.requestUpdate();
    expect(linked.ok).toBe(false);

    if (!linked.ok) {
      expect(linked.status).toBe(503);
      expect(linked.code).toBe("unavailable");
      expect(linked.message).toContain("symlink");
    }

    expect(await readFile(target, "utf8")).toBe("original");

    // Missing request directory
    const missingDirService = createUpdateService({
      updater: { statusDir, requestDir: join(outsideDir, "does-not-exist") },
      revision: null,
      canRequest: true,
      log: () => {},
    });

    const missing = await missingDirService.requestUpdate();
    expect(missing.ok).toBe(false);

    if (!missing.ok) {
      expect(missing.status).toBe(503);
      expect(missing.message).not.toContain(outsideDir);
    }
  });
});

describe("update HTTP endpoints, auth, CSRF, and guest isolation", () => {
  it("disables update requests when AUTH_MODE=none even if updater directories are configured", async () => {
    const vault = await copyExampleVault();
    const statusDir = await makeTempDir("brain-upd-status-");
    const requestDir = await makeTempDir("brain-upd-req-");
    const dataDir = await makeTempDir("brain-upd-data-");

    const index = await VaultIndex.open(vault.root, {
      timezone: "UTC",
      checkRunner: { run: async () => [] },
    });

    const hub = new EventHub();
    const queue = new GitQueue({ root: vault.root, author: null, remote: null });
    const tasks = openTaskStore(join(dataDir, "app.db"));

    try {
      const config = loadConfig({
        VAULT_PATH: vault.root,
        DATA_PATH: dataDir,
        UPDATER_STATUS_DIR: statusDir,
        UPDATER_REQUEST_DIR: requestDir,
      });

      const app = createApp({
        config,
        index,
        hub,
        sync: queue,
        readLog,
        register: (routes) =>
          registerAppRoutes(routes, { config, index, hub, queue, tasks, isRepository: false }),
      });

      const statusRes = await app.request("/api/update");
      expect(statusRes.status).toBe(200);
      expect(statusRes.headers.get("Cache-Control")).toBe("no-store");
      const status = UpdateStatusSchema.parse(await statusRes.json());
      expect(status.configured).toBe(true);
      expect(status.canRequest).toBe(false);

      const reqRes = await app.request("/api/update/request", {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: "{}",
      });

      expect(reqRes.status).toBe(403);
      expect(ApiErrorSchema.parse(await reqRes.json()).error.code).toBe("forbidden");
      expect(await readdir(requestDir)).toEqual([]);
    } finally {
      tasks.close();
      index.close();
      await vault.cleanup();
    }
  });

  it("enforces owner auth, guest isolation, CSRF, and parameterless POST under Tailscale mode", async () => {
    const vault = await copyExampleVault();
    const statusDir = await makeTempDir("brain-upd-status-");
    const requestDir = await makeTempDir("brain-upd-req-");
    const dataDir = await makeTempDir("brain-upd-data-");
    const shared = assignments(":memory:");

    const index = await VaultIndex.open(vault.root, {
      timezone: "UTC",
      checkRunner: { run: async () => [] },
    });

    const hub = new EventHub();
    const queue = new GitQueue({ root: vault.root, author: null, remote: null });
    const tasks = openTaskStore(join(dataDir, "app.db"));

    try {
      const config = loadConfig({
        VAULT_PATH: vault.root,
        DATA_PATH: dataDir,
        HOST: "0.0.0.0",
        AUTH_MODE: "tailscale",
        ALLOWED_USER: "owner@example.test",
        UPDATER_STATUS_DIR: statusDir,
        UPDATER_REQUEST_DIR: requestDir,
        BRAIN_REVISION: "cffce9e",
      });

      const app = createApp({
        config,
        index,
        hub,
        sync: queue,
        readLog,
        guestRoutes: (routes) => shared.publicRoutes(routes),
        register(routes) {
          shared.owner(routes);
          registerAppRoutes(routes, { config, index, hub, queue, tasks, isRepository: false });
        },
      });

      // Guest routes remain reachable and do not expose update endpoints
      const shareHtml = await app.request("http://brain.tail.ts.net/share");
      expect(shareHtml.status).toBe(200);
      expect(await shareHtml.text()).not.toContain("/api/update");

      const shareJs = await app.request("http://brain.tail.ts.net/share/app.js");
      expect(shareJs.status).toBe(200);
      expect(await shareJs.text()).not.toContain("/api/update");

      // Unauthenticated guest cannot read or trigger updates
      expect((await app.request("http://brain.tail.ts.net/api/update")).status).toBe(401);
      expect(
        (
          await app.request("http://brain.tail.ts.net/api/update/request", {
            method: "POST",
            headers: {
              "X-Forwarded-Proto": "https",
              Origin: "https://brain.tail.ts.net",
              "Sec-Fetch-Site": "same-origin",
            },
          })
        ).status,
      ).toBe(401);

      // Wrong Tailscale user is denied
      expect(
        (
          await app.request("http://brain.tail.ts.net/api/update", {
            headers: { "Tailscale-User-Login": "other@example.test" },
          })
        ).status,
      ).toBe(401);

      const ownerHeaders = {
        "Tailscale-User-Login": "owner@example.test",
        "X-Forwarded-Proto": "https",
        Origin: "https://brain.tail.ts.net",
        "Sec-Fetch-Site": "same-origin",
      };

      // Cross-origin CSRF attempts from owner are refused
      const csrfHeaders: Record<string, string>[] = [
        {
          "Tailscale-User-Login": "owner@example.test",
          "X-Forwarded-Proto": "https",
          Origin: "https://evil.example",
        },
        {
          "Tailscale-User-Login": "owner@example.test",
          "X-Forwarded-Proto": "https",
          "Sec-Fetch-Site": "cross-site",
        },
        {
          "Tailscale-User-Login": "owner@example.test",
          "X-Forwarded-Proto": "https",
          Origin: "null",
        },
      ];

      for (const badHeaders of csrfHeaders) {
        const csrfRes = await app.request("http://brain.tail.ts.net/api/update/request", {
          method: "POST",
          headers: badHeaders,
          body: "{}",
        });

        expect(csrfRes.status).toBe(403);
      }

      // Arbitrary parameters in body or query are rejected
      for (const badBody of [
        JSON.stringify({ branch: "evil" }),
        JSON.stringify({ command: "id" }),
        JSON.stringify(["x"]),
        '"string"',
        "not-json",
      ]) {
        const res = await app.request("http://brain.tail.ts.net/api/update/request", {
          method: "POST",
          headers: { ...ownerHeaders, "Content-Type": "application/json" },
          body: badBody,
        });

        expect(res.status).toBe(400);
        expect(ApiErrorSchema.parse(await res.json()).error.code).toBe("bad-request");
      }

      const badQueryRes = await app.request(
        "http://brain.tail.ts.net/api/update/request?branch=evil",
        {
          method: "POST",
          headers: ownerHeaders,
          body: "{}",
        },
      );

      expect(badQueryRes.status).toBe(400);
      expect(await readdir(requestDir)).toEqual([]);

      // Valid same-origin owner request with private=1 query succeeds and coalesces
      const first = await app.request("http://brain.tail.ts.net/api/update/request?private=1", {
        method: "POST",
        headers: { ...ownerHeaders, "Content-Type": "application/json" },
        body: "{}",
      });

      expect(first.status).toBe(202);
      expect(first.headers.get("Cache-Control")).toBe("no-store");
      const firstBody = UpdateRequestResultSchema.parse(await first.json());
      expect(firstBody.outcome).toBe("queued");
      expect(firstBody.coalesced).toBe(false);
      expect(firstBody.status.state).toBe("requested");
      expect(firstBody.status.runningRevision).toBe("cffce9e");

      const second = await app.request("http://brain.tail.ts.net/api/update/request", {
        method: "POST",
        headers: ownerHeaders,
      });

      expect(second.status).toBe(202);
      const secondBody = UpdateRequestResultSchema.parse(await second.json());
      expect(secondBody.outcome).toBe("coalesced");
      expect(secondBody.coalesced).toBe(true);
      expect(secondBody.requestId).toBe(firstBody.requestId);
    } finally {
      shared.close();
      tasks.close();
      index.close();
      await vault.cleanup();
    }
  });

  it("enforces OIDC session, CSRF provenance, and unconfigured 503 behavior", async () => {
    const vault = await copyExampleVault();
    const dataDir = await makeTempDir("brain-upd-oidc-");
    const statusDir = await makeTempDir("brain-upd-status-");
    const requestDir = await makeTempDir("brain-upd-req-");
    const secret = "a-session-secret-that-is-long-enough-for-tests";

    const index = await VaultIndex.open(vault.root, {
      timezone: "UTC",
      checkRunner: { run: async () => [] },
    });

    const hub = new EventHub();
    const queue = new GitQueue({ root: vault.root, author: null, remote: null });
    const tasks = openTaskStore(join(dataDir, "app.db"));
    const shared = assignments(":memory:");

    const loaded = loadConfig({
      VAULT_PATH: vault.root,
      DATA_PATH: dataDir,
      HOST: "0.0.0.0",
      AUTH_MODE: "oidc",
      PUBLIC_URL: "https://brain.test",
      OIDC_ISSUER_URL: "https://id.test",
      OIDC_CLIENT_ID: "brain",
      OIDC_CLIENT_SECRET: "client-secret",
      OIDC_ALLOWED_SUBJECTS: "owner-sub",
      SESSION_SECRET: secret,
      UPDATER_STATUS_DIR: statusDir,
      UPDATER_REQUEST_DIR: requestDir,
    });

    if (loaded.auth.mode !== "oidc") throw new Error("expected oidc");

    const sessions = new SessionStore(join(dataDir, "app.db"), {
      secret,
      idleMs: loaded.auth.sessionIdleMs,
      absoluteMs: loaded.auth.sessionAbsoluteMs,
    });

    const session = sessions.create(
      { sub: "owner-sub", name: "Owner", email: null, picture: null },
      null,
    );

    const makeOidcApp = (config: Config) => {
      if (config.auth.mode !== "oidc") throw new Error("expected oidc");

      return createApp({
        config,
        index,
        hub,
        sync: localSyncStatus(false),
        readLog,
        guestRoutes: (routes) => shared.publicRoutes(routes),
        oidc: { sessions, provider: createOidcProvider(config.auth) },
        register: (routes) =>
          registerAppRoutes(routes, { config, index, hub, queue, tasks, isRepository: false }),
      });
    };

    try {
      const app = makeOidcApp(loaded);

      // Unauthenticated (or guest) cannot access /api/update or /api/update/request
      expect((await app.request("https://brain.test/share")).status).toBe(200);
      const unauthGet = await app.request("https://brain.test/api/update");
      expect(unauthGet.status).toBe(401);
      expect(ApiErrorSchema.parse(await unauthGet.json()).error.code).toBe("unauthenticated");

      const unauthPost = await app.request("https://brain.test/api/update/request", {
        method: "POST",
        headers: { Origin: "https://brain.test" },
      });

      expect(unauthPost.status).toBe(401);

      // Authenticated owner without Origin or Sec-Fetch-Site is refused by OIDC CSRF check
      const unproven = await app.request("https://brain.test/api/update/request", {
        method: "POST",
        headers: { Cookie: `__Host-brain-session=${session.id}` },
      });

      expect(unproven.status).toBe(403);

      // Authenticated owner with same-origin succeeds
      const ok = await app.request("https://brain.test/api/update/request", {
        method: "POST",
        headers: {
          Cookie: `__Host-brain-session=${session.id}`,
          Origin: "https://brain.test",
          "Content-Type": "application/json",
        },
        body: "{}",
      });

      expect(ok.status).toBe(202);
      expect(UpdateRequestResultSchema.parse(await ok.json()).outcome).toBe("queued");

      // Unconfigured instance returns safe default on GET and 503 on POST
      const unconfiguredApp = makeOidcApp({ ...loaded, updater: null });

      const getUnconf = await unconfiguredApp.request("https://brain.test/api/update", {
        headers: { Cookie: `__Host-brain-session=${session.id}` },
      });

      expect(getUnconf.status).toBe(200);
      expect(UpdateStatusSchema.parse(await getUnconf.json())).toMatchObject({
        configured: false,
        canRequest: false,
        state: "unconfigured",
      });

      const postUnconf = await unconfiguredApp.request("https://brain.test/api/update/request", {
        method: "POST",
        headers: {
          Cookie: `__Host-brain-session=${session.id}`,
          Origin: "https://brain.test",
        },
      });

      expect(postUnconf.status).toBe(503);
      expect(ApiErrorSchema.parse(await postUnconf.json()).error.code).toBe("unavailable");
    } finally {
      shared.close();
      sessions.close();
      tasks.close();
      index.close();
      await vault.cleanup();
    }
  });

  it("rate limits excessive POST /api/update/request calls", async () => {
    const statusDir = await makeTempDir("brain-upd-status-");
    const requestDir = await makeTempDir("brain-upd-req-");
    const app = new Hono();

    registerUpdateRoutes(app, {
      service: createUpdateService({
        updater: { statusDir, requestDir },
        revision: null,
        canRequest: true,
        log: () => {},
      }),
      authMode: "oidc",
      trustProxy: false,
      requestRateLimit: 2,
    });

    expect((await app.request("/api/update/request", { method: "POST" })).status).toBe(202);
    expect((await app.request("/api/update/request", { method: "POST" })).status).toBe(202);

    const limited = await app.request("/api/update/request", { method: "POST" });
    expect(limited.status).toBe(429);
    expect(ApiErrorSchema.parse(await limited.json()).error.code).toBe("rate-limited");
  });
});
