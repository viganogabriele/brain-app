import { basename } from "node:path";
import {
  AgendaEntrySchema,
  ApiErrorSchema,
  CommitSchema,
  DelegationRegisterSchema,
  GraphSchema,
  ItemDetailSchema,
  ItemSummarySchema,
  MetaSchema,
  ProblemSchema,
  SearchResultSchema,
  TodaySchema,
} from "@brain/shared";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { loadConfig } from "../../src/config.ts";
import { EventHub } from "../../src/events/hub.ts";
import { readLog } from "../../src/git/log.ts";
import { createApp } from "../../src/http/app.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { localSyncStatus } from "../../src/sync/status.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

let index: VaultIndex;
let cleanup: () => Promise<void>;
let app: ReturnType<typeof createApp>;
let root: string;
const now = () => new Date("2026-10-20T12:00:00Z");

beforeEach(async () => {
  ({ root, cleanup } = await copyExampleVault({ git: true }));
  index = await VaultIndex.open(root, {
    timezone: "UTC",
    now,
    checkRunner: { run: async () => [] },
  });
  app = createApp({
    config: loadConfig({ VAULT_PATH: root, TZ: "UTC" }),
    index,
    hub: new EventHub(),
    sync: localSyncStatus(false),
    readLog,
    now,
  });
});

afterEach(async () => {
  index.close();
  await cleanup();
});

it("serves every JSON read route with the shared shapes", async () => {
  const metaResponse = await app.request("/api/meta");
  expect(metaResponse.status).toBe(200);
  const meta = MetaSchema.parse(await metaResponse.json());
  expect(meta).toMatchObject({
    vaultName: basename(root),
    today: "2026-10-20",
    sync: { state: "local", remote: false },
  });

  for (const collection of meta.collections) {
    const response = await app.request(
      `/api/collections/${encodeURIComponent(collection.name)}/items`,
    );

    expect(response.status).toBe(200);
    const items = ItemSummarySchema.array().parse(await response.json());
    expect(items.length).toBe(collection.count);

    for (const item of items) {
      const detail = await app.request(
        `/api/items/${item.path.split("/").map(encodeURIComponent).join("/")}`,
      );

      expect(detail.status).toBe(200);
      expect(ItemDetailSchema.parse(await detail.json()).history).toHaveLength(1);
    }
  }

  expect(ItemSummarySchema.array().parse(await (await app.request("/api/notes")).json())).toEqual(
    index.notes({ includePrivate: false }),
  );
  expect(
    DelegationRegisterSchema.parse(await (await app.request("/api/delegations")).json()),
  ).toEqual(index.delegations({ includePrivate: false }));
  GraphSchema.parse(await (await app.request("/api/graph")).json());
  ProblemSchema.array().parse(await (await app.request("/api/problems")).json());
  const today = TodaySchema.parse(await (await app.request("/api/today")).json());
  expect(today.today).toBe("2026-10-20");
  expect(today.recent).toHaveLength(1);

  const agenda = AgendaEntrySchema.array().parse(
    await (await app.request("/api/agenda?from=2026-10-01&to=2026-10-31")).json(),
  );

  expect(agenda.length).toBeGreaterThan(0);
  expect(agenda.every((entry) => entry.day >= "2026-10-01" && entry.day <= "2026-10-31")).toBe(
    true,
  );

  const search = SearchResultSchema.array().parse(
    await (await app.request("/api/search?q=garden&limit=2")).json(),
  );

  expect(search.length).toBeGreaterThan(0);
  expect(search.length).toBeLessThanOrEqual(2);

  const history = CommitSchema.array().parse(
    await (await app.request("/api/changes?path=index.md&limit=1")).json(),
  );

  expect(history).toHaveLength(1);
  expect(
    CommitSchema.array().parse(await (await app.request("/api/changes?path=absent.md")).json()),
  ).toEqual([]);
  expect(localSyncStatus(true).get()).toMatchObject({ state: "idle", remote: true });
});

it("returns typed errors for missing resources, unsafe paths and invalid queries", async () => {
  for (const path of [
    "/api/collections/absent/items",
    "/api/items/absent.md",
    "/api/items/%2e%2e%2findex.md",
    "/api/items/%2findex.md",
    "/api/items/%ZZ",
    "/api/nope",
  ]) {
    const response = await app.request(path);
    expect(response.status, path).toBe(404);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("not-found");
  }

  for (const path of [
    "/api/meta?private=yes",
    "/api/events?private=yes",
    "/api/search?limit=0",
    "/api/changes?limit=201",
    "/api/agenda?from=wrong&to=2026-10-20",
    "/api/agenda",
  ]) {
    const response = await app.request(path);
    expect(response.status, path).toBe(400);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("bad-request");
  }
});

it("mounts the event stream and hides internal error details", async () => {
  const controller = new AbortController();
  const response = await app.request("/api/events", { signal: controller.signal });
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body?.getReader();
  expect(new TextDecoder().decode((await reader?.read())?.value)).toContain('"type":"hello"');
  controller.abort();
  await reader?.cancel();

  const broken = createApp({
    config: loadConfig({ VAULT_PATH: root }),
    index,
    hub: new EventHub(),
    sync: localSyncStatus(false),
    readLog: async () => {
      throw new Error("sensitive");
    },
  });

  const error = await broken.request("/api/changes");
  expect(error.status).toBe(500);
  expect(ApiErrorSchema.parse(await error.json())).toEqual({
    error: { code: "internal", message: "Internal server error" },
  });
});
