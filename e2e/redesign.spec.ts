import { expect, test } from "@playwright/test";
import { ItemDetailSchema } from "../shared/src/index.ts";

test("reads Markdown and edits its source in the same view on desktop and phone", async ({
  page,
  request,
}, testInfo) => {
  const path = "notes/garden-plan.md";
  const original = ItemDetailSchema.parse(await (await request.get(`/api/items/${path}`)).json());
  await page.goto("/notes");
  await page.getByRole("searchbox", { name: "Search notes" }).fill("Garden plan");
  await page.getByRole("link", { name: "Garden plan", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Garden plan", exact: true })).toBeVisible();
  expect(await page.locator("main").evaluate((main) => main.scrollTop)).toBe(0);
  await expect(
    page.getByRole("region", { name: "History" }).locator("details"),
  ).not.toHaveAttribute("open", "");
  await page.getByRole("button", { name: "Edit source" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const editor = page.getByRole("region", { name: "Body" }).locator(".cm-content");
  await expect(editor).toBeVisible();
  const marker = `Source review ${testInfo.project.name}`;
  await editor.fill(`${original.source}\n\n## ${marker}\n\n**Readable Markdown**\n`);

  const write = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/ops/write-source") && response.request().method() === "POST",
  );

  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect((await write).status()).toBe(200);
  await expect(page.getByRole("heading", { name: marker, exact: true })).toBeVisible();
  await expect(
    page.locator(".markdown-body strong").filter({ hasText: "Readable Markdown" }).last(),
  ).toBeVisible();
  const saved = ItemDetailSchema.parse(await (await request.get(`/api/items/${path}`)).json());
  expect(saved.body).toContain(`## ${marker}`);
  await page.getByRole("button", { name: "Edit source" }).click();
  await editor.fill("Discarded draft");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  const cancelled = ItemDetailSchema.parse(await (await request.get(`/api/items/${path}`)).json());
  expect(cancelled.hash).toBe(saved.hash);
});

test("quick-edits a contact in its table or mobile card and persists the file", async ({
  page,
  request,
}, testInfo) => {
  await page.goto("/c/contacts");
  const phone = testInfo.project.name === "phone";

  const person = phone
    ? page
        .locator("article")
        .filter({ has: page.getByRole("link", { name: "Marta Quiroga", exact: true }) })
    : page
        .getByRole("table")
        .getByRole("row")
        .filter({ has: page.getByRole("link", { name: "Marta Quiroga", exact: true }) });

  if (phone) await person.getByRole("button", { name: "Quick edit", exact: true }).click();
  await person.getByRole("button", { name: "Edit role", exact: true }).click();
  const input = person.getByRole("textbox", { name: "role", exact: true });
  await input.fill(`Designer · ${testInfo.project.name}`);

  const write = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/ops/set-field") && response.request().method() === "POST",
  );

  await input.press("Enter");
  expect((await write).status()).toBe(200);
  await expect(
    person.getByText(`Designer · ${testInfo.project.name}`, { exact: true }).first(),
  ).toBeVisible();

  const saved = ItemDetailSchema.parse(
    await (await request.get("/api/items/contacts/marta-quiroga.md")).json(),
  );

  expect(saved.fields.role).toBe(`Designer · ${testInfo.project.name}`);
});

test("keeps navigation and main views within narrow and wide screens", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === "phone",
    "Each breakpoint is already exercised by the desktop project",
  );
  test.setTimeout(180_000);

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });

    for (const path of ["/notes", "/c/contacts", "/c/gatherings", "/c/books", "/tasks", "/graph"]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();

      const overflow = await page
        .locator("main")
        .evaluate((main) => main.scrollWidth - main.clientWidth);

      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
});
