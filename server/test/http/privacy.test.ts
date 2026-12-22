import { execFile } from "node:child_process";
import { appendFile, mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  CommitSchema,
  ItemDetailSchema,
  MetaSchema,
  PRIVATE_LINE,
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
import { compileRules } from "../../src/vault/globs.ts";
import { scanVault } from "../../src/vault/scan.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

const run = promisify(execFile);
let root: string;
let cleanup: () => Promise<void>;
let index: VaultIndex;
let hub: EventHub;
let app: ReturnType<typeof createApp>;
const v = { includePrivate: true };

beforeEach(async () => {
  ({ root, cleanup } = await copyExampleVault({ git: true }));
  index = await VaultIndex.open(root, {
    timezone: "UTC",
    now: () => new Date("2026-10-20T12:00:00Z"),
    checkRunner: { run: async () => [] },
  });
  hub = new EventHub();
  app = createApp({
    config: loadConfig({ VAULT_PATH: root, TZ: "UTC" }),
    index,
    hub,
    sync: localSyncStatus(false),
    readLog,
  });
});

afterEach(async () => {
  index.close();
  await cleanup();
});

async function commit(paths: string[], subject: string) {
  for (const path of paths) await appendFile(join(root, path), "\n");
  await run("git", ["add", "-A"], { cwd: root });
  await run("git", ["commit", "-m", subject], { cwd: root });
}

it("preserves a private item's slug as plain public prose and redacts only its path in commits", async () => {
  const privatePath = "notes/plans.md";
  const publicPath = "notes/public-prose.md";
  const prose = "# Public prose\nWe make plans for tomorrow.\n";
  await writeFile(join(root, privatePath), "---\nprivate: true\n---\n# Hidden\n");
  await writeFile(join(root, publicPath), prose);
  await index.reload([privatePath, publicPath]);

  const response = await app.request(`/api/items/${publicPath}`);
  expect(response.status).toBe(200);
  const item = ItemDetailSchema.parse(await response.json());
  expect(item.body).toBe(prose);
  expect(item.source).toBe(prose);

  const searchResponse = await app.request("/api/search?q=plans");
  expect(searchResponse.status).toBe(200);
  const results = SearchResultSchema.array().parse(await searchResponse.json());
  expect(results.find((result) => result.path === publicPath)?.snippet).toContain(
    "We make plans for tomorrow.",
  );
  expect(results.some((result) => result.path === privatePath)).toBe(false);

  await commit([privatePath, publicPath], `app: plans for ${privatePath} and ${publicPath}`);

  for (const path of ["/api/changes", "/api/today", `/api/items/${publicPath}`]) {
    const data = await (await app.request(path)).json();

    const commits =
      path === "/api/changes"
        ? CommitSchema.array().parse(data)
        : path === "/api/today"
          ? TodaySchema.parse(data).recent
          : ItemDetailSchema.parse(data).history;

    expect(commits[0]).toMatchObject({
      subject: `app: plans for a private file and ${publicPath}`,
      files: [publicPath],
    });
  }
});

it("names no issue file in the changes, since its name is the issue's title", async () => {
  const path = ".brain/issues/jonas-weber/fire-him.md";
  await mkdir(join(root, ".brain/issues/jonas-weber"), { recursive: true });
  await commit([path], `app: create issue ${path}`);
  await commit([path, "index.md"], `app: index.md and ${path}`);

  for (const url of ["/api/changes", `/api/changes?path=${encodeURIComponent(path)}`, "/api/today"])
    expect(await (await app.request(url)).text(), url).not.toContain("fire-him");

  const shown = CommitSchema.array().parse(await (await app.request("/api/changes")).json());
  expect(shown[0]).toMatchObject({ subject: "app: index.md and a private file" });
  expect(await (await app.request("/api/changes?private=1")).text()).toContain("fire-him");
});

const readMeta = async (query: string) =>
  MetaSchema.parse(await (await app.request(`/api/meta${query}`)).json());

it("says how many items are hidden, and nothing else about them", async () => {
  const shown = await readMeta("");
  const all = await readMeta("?private=1");
  const count = (meta: typeof all) => meta.collections.reduce((sum, entry) => sum + entry.count, 0);

  const hidden = shown.collections.reduce((sum, entry) => sum + (entry.hiddenCount ?? 0), 0);

  expect(shown.hiddenCount).toBeGreaterThan(0);
  expect(hidden).toBe(count(all) - count(shown));
  expect(all.hiddenCount).toBe(0);
  expect(all.collections.every((entry) => entry.hiddenCount === 0)).toBe(true);
  expect(index.collections({ includePrivate: false })[0]).not.toHaveProperty("hiddenCount");
});

it("withholds fixture private paths, slugs and lines on every read route", async () => {
  const scan = await scanVault(root, compileRules(index.model.rules));
  const hidden = scan.items.filter((file) => file.isPrivate);

  const lines = scan.items.flatMap((file) =>
    file.content.split(/\r?\n/).filter((line) => PRIVATE_LINE.test(line)),
  );

  expect(hidden.length).toBeGreaterThan(0);
  expect(lines.length).toBeGreaterThan(0);
  const secret = hidden[0];
  expect(secret).toBeDefined();

  if (!secret) throw new Error("Fixture has no private item");
  await commit([secret.path, "index.md"], `app: index.md and ${secret.path}`);
  await commit([secret.path], `agent: ${secret.path}`);

  const paths = [
    "/api/meta",
    "/api/notes",
    "/api/delegations",
    "/api/graph",
    "/api/problems",
    "/api/today",
    "/api/agenda?from=1000-01-01&to=9999-12-31",
    "/api/changes",
    "/api/changes?path=index.md",
  ];

  for (const collection of index.collections(v)) {
    paths.push(`/api/collections/${encodeURIComponent(collection.name)}/items`);
  }

  const items = [
    ...index.notes(v),
    ...index.collections(v).flatMap((collection) => index.items(collection.name, v) ?? []),
  ];

  for (const item of items) {
    paths.push(`/api/items/${item.path.split("/").map(encodeURIComponent).join("/")}`);
    paths.push(`/api/changes?path=${encodeURIComponent(item.path)}`);
  }

  const words = new Set(
    lines.flatMap((line) => line.replace(/\[private\]/gi, "").match(/[\p{L}\p{N}-]{3,}/gu) ?? []),
  );

  for (const word of words) paths.push(`/api/search?q=${encodeURIComponent(word)}`);
  const publicTexts: string[] = [];
  const privateTexts: string[] = [];
  const forbidden = [...hidden.flatMap((file) => [file.path, file.slug]), ...lines];

  for (const path of paths) {
    const response = await app.request(path);
    expect([200, 404]).toContain(response.status);
    const text = await response.text();

    for (const value of forbidden)
      expect(text, path).not.toContain(JSON.stringify(value).slice(1, -1));
    publicTexts.push(text);
    const full = await app.request(`${path}${path.includes("?") ? "&" : "?"}private=1`);
    expect(full.status, path).toBe(200);
    privateTexts.push(await full.text());
  }

  for (const value of forbidden)
    expect(privateTexts.join("\n")).toContain(JSON.stringify(value).slice(1, -1));
  expect(publicTexts.join("\n")).toContain("a private file");

  for (const file of hidden)
    expect((await app.request(`/api/items/${file.path}`)).status).toBe(404);

  for (const flag of ["", "?private=1"]) {
    const controller = new AbortController();
    const response = await app.request(`/api/events${flag}`, { signal: controller.signal });
    const reader = response.body?.getReader();
    await reader?.read();
    hub.publish({ type: "index", version: index.version, changed: [secret.path, "index.md"] });
    const event = new TextDecoder().decode((await reader?.read())?.value);
    expect(event).toContain("index.md");

    if (flag) expect(event).toContain(secret.path);
    else expect(event).not.toContain(secret.path);
    controller.abort();
    await reader?.cancel();
  }
});

it("returns ten visible commits despite hidden commits and retains privacy after deletion", async () => {
  const privateItem = index
    .collections(v)
    .flatMap((collection) => index.items(collection.name, v) ?? [])
    .find((item) => item.private);

  if (!privateItem) throw new Error("Fixture has no private item");

  for (let i = 0; i < 11; i += 1) {
    await commit(["index.md"], `external: public ${i}`);
    await commit([privateItem.path], `app: ${privateItem.path}`);
  }

  const today = TodaySchema.parse(await (await app.request("/api/today")).json());
  expect(today.recent).toHaveLength(10);
  expect(today.recent.every((entry) => entry.subject.startsWith("external: public"))).toBe(true);
  await unlink(join(root, privateItem.path));
  await run("git", ["add", "-A"], { cwd: root });
  await run("git", ["commit", "-m", `external: remove ${privateItem.path}`], { cwd: root });
  await index.reload([privateItem.path]);
  const changes = await app.request("/api/changes?limit=200");
  expect(await changes.text()).not.toContain(privateItem.path);
  expect(
    CommitSchema.array()
      .parse(await (await app.request("/api/changes?private=1&limit=200")).json())
      .some((entry) => entry.files.includes(privateItem.path)),
  ).toBe(true);
});
