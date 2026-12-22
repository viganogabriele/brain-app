import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { GraphSchema, ItemDetailSchema, WriteResultSchema } from "../shared/src/index.ts";
import { expect, test } from "@playwright/test";

test("direct writes become single commits, update the open page, and undo exactly", async ({
  page,
  request,
}, testInfo) => {
  const vault = process.env.E2E_VAULT ?? "";
  const slug = `write-flow-${testInfo.project.name}`;
  const path = `tasks/${slug}.md`;

  const command = (args: string[]) =>
    execFileSync("git", args, { cwd: vault, encoding: "utf8" }).trim();

  const count = () => Number(command(["rev-list", "--count", "HEAD"]));
  const initial = count();

  const created = await request.post("/api/ops/create-item", {
    data: { collection: "tasks", fields: { title: slug, due: "2026-11-01", done: false } },
  });

  expect(created.status()).toBe(200);
  expect(WriteResultSchema.parse(await created.json()).path).toBe(path);
  expect(count()).toBe(initial + 1);
  expect(command(["log", "-1", "--format=%s"])).toBe(`app: createItem ${path}`);

  await page.goto(`/items/${path}`);
  await expect(page.getByRole("heading", { name: slug, exact: true })).toBeVisible();
  const original = readFileSync(join(vault, path), "utf8");
  const item = ItemDetailSchema.parse(await (await request.get(`/api/items/${path}`)).json());

  const edited = await request.post("/api/ops/set-field", {
    data: { path, key: "due", value: "2026-11-02", baseHash: item.hash },
  });

  expect(edited.status()).toBe(200);
  expect(count()).toBe(initial + 2);
  expect(readFileSync(join(vault, path), "utf8")).toBe(
    original.replace("2026-11-01", "2026-11-02"),
  );
  expect(command(["status", "--porcelain=v1"])).toBe("");

  const stale = await request.post("/api/ops/set-field", {
    data: { path, key: "done", value: true, baseHash: item.hash },
  });

  expect(stale.status()).toBe(409);
  expect(count()).toBe(initial + 2);

  const updated = WriteResultSchema.parse(await edited.json());
  const previous = readFileSync(join(vault, path), "utf8");
  const marker = `Source saved from ${testInfo.project.name}`;

  const saved = await request.post("/api/ops/write-source", {
    data: { path, content: `${previous}\n${marker}\n`, baseHash: updated.hash },
  });

  expect(saved.status()).toBe(200);
  const source = WriteResultSchema.parse(await saved.json());
  expect(count()).toBe(initial + 3);
  await expect(page.getByText(marker, { exact: true })).toBeVisible({ timeout: 2_000 });

  const graph = GraphSchema.parse(await (await request.get("/api/graph")).json());
  expect(graph.nodes.some((node) => node.id === path)).toBe(true);
  const undone = await request.post("/api/ops/undo", { data: { commit: source.commit } });
  expect(undone.status()).toBe(200);
  expect(count()).toBe(initial + 4);
  expect(readFileSync(join(vault, path), "utf8")).toBe(previous);
  await expect(page.getByText(marker, { exact: true })).toHaveCount(0);
  expect(command(["status", "--porcelain=v1"])).toBe("");
});

test("inline properties require activation, cancel without writing and undo a saved edit", async ({
  page,
  request,
}, testInfo) => {
  const vault = process.env.E2E_VAULT ?? "";
  const title = `Inline check ${testInfo.project.name}`;

  const command = (args: string[]) =>
    execFileSync("git", args, { cwd: vault, encoding: "utf8" }).trim();

  const count = () => Number(command(["rev-list", "--count", "HEAD"]));
  const initial = count();
  const role = (name: string) => page.getByText(name, { exact: true }).first();

  const created = await request.post("/api/ops/create-item", {
    data: { collection: "contacts", fields: { name: title, role: "Baker" } },
  });

  expect(created.status()).toBe(200);
  const path = WriteResultSchema.parse(await created.json()).path;

  if (!path) throw new Error("Created item has no path");
  const original = readFileSync(join(vault, path), "utf8");

  await page.goto(`/items/${path}`);
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "role", exact: true })).toHaveCount(0);
  expect(count()).toBe(initial + 1);

  const properties = page.getByRole("button", { name: "Properties", exact: true });

  if ((await properties.getAttribute("aria-expanded")) === "false") await properties.click();
  await page.getByRole("button", { name: "Edit role", exact: true }).click();
  const input = page.getByRole("textbox", { name: "role", exact: true });
  await expect(input).toBeFocused();
  await input.fill("Discard this draft");
  await input.press("Escape");
  await expect(input).toHaveCount(0);
  expect(readFileSync(join(vault, path), "utf8")).toBe(original);
  expect(count()).toBe(initial + 1);

  await page.getByRole("button", { name: "Edit role", exact: true }).click();
  await input.fill("Potter");
  await input.press("Enter");
  await expect(role("Potter")).toBeVisible();
  // The page shows the change before its commit is made.
  await expect.poll(count).toBe(initial + 2);
  expect(command(["log", "-1", "--format=%s"])).toBe(`app: setField ${path}`);

  await page.getByRole("button", { name: /^History/ }).click();
  await page.getByRole("button", { name: `Undo app: setField ${path}`, exact: true }).click();
  await expect(role("Baker")).toBeVisible();
  await expect.poll(count).toBe(initial + 3);
  expect(readFileSync(join(vault, path), "utf8")).toBe(original);
  expect(command(["status", "--porcelain=v1"])).toBe("");
});
