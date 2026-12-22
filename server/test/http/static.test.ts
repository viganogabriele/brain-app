import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApiErrorSchema } from "@brain/shared";
import { expect, it } from "vite-plus/test";
import { loadConfig } from "../../src/config.ts";
import { EventHub } from "../../src/events/hub.ts";
import { readLog } from "../../src/git/log.ts";
import { createApp } from "../../src/http/app.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { localSyncStatus } from "../../src/sync/status.ts";

it("goes by the name in theme.md, in the page and in the installed app", async () => {
  const root = await mkdtemp(join(tmpdir(), "brain-named-"));
  const index = await VaultIndex.open(root, { timezone: "UTC" });

  try {
    await writeFile(
      join(root, "index.html"),
      '<meta name="apple-mobile-web-app-title" content="Brain" /><title>Brain</title>',
    );
    await writeFile(join(root, "manifest.webmanifest"), '{"name":"Brain","start_url":"/"}');
    await mkdir(join(root, ".brain"));
    await writeFile(join(root, ".brain/theme.md"), '---\nname: "Tom & <Jo>"\n---\n');

    const app = createApp({
      config: loadConfig({ VAULT_PATH: root, WEB_DIST: root }),
      index,
      hub: new EventHub(),
      sync: localSyncStatus(false),
      readLog,
    });

    const page = await (await app.request("/")).text();

    expect(page).toContain("<title>Tom &amp; &lt;Jo&gt;</title>");
    expect(page).toContain('content="Tom &amp; &lt;Jo&gt;"');
    expect(await (await app.request("/manifest.webmanifest")).json()).toEqual({
      name: "Tom & <Jo>",
      short_name: "Tom & <Jo>",
      start_url: "/",
    });
  } finally {
    index.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("serves assets and SPA routes while keeping API misses JSON", async () => {
  const root = await mkdtemp(join(tmpdir(), "brain-static-"));
  const index = await VaultIndex.open(root, { timezone: "UTC" });

  try {
    await writeFile(join(root, "index.html"), "<html>shell</html>");
    await mkdir(join(root, "assets"));
    await writeFile(join(root, "assets/asset.js"), "export const value = 1;");

    const app = createApp({
      config: loadConfig({ VAULT_PATH: root, WEB_DIST: root }),
      index,
      hub: new EventHub(),
      sync: localSyncStatus(false),
      readLog,
    });

    const asset = await app.request("/assets/asset.js");
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe("export const value = 1;");
    expect(asset.headers.get("cache-control")).toContain("immutable");
    const missing = await app.request("/assets/old.js");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("no-store");
    const spa = await app.request("/c/contacts");
    expect(spa.status).toBe(200);
    expect(await spa.text()).toBe("<html>shell</html>");

    for (const path of ["/api/nope", "/api"]) {
      const response = await app.request(path);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("content-type")).toContain("application/json");
      ApiErrorSchema.parse(await response.json());
    }
  } finally {
    index.close();
    await rm(root, { recursive: true, force: true });
  }
});
