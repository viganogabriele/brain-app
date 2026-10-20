import { appendFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

test("an edit on disk shows on the open page within 2 seconds, without reload", async ({
  page,
}) => {
  const vault = process.env.E2E_VAULT ?? "";
  const marker = `Live marker ${Date.now()}`;

  await page.goto("/items/contacts/marta-quiroga.md");
  await expect(page.getByRole("heading", { name: "Marta Quiroga" }).first()).toBeVisible();

  const navigations: string[] = [];

  page.on("framenavigated", (frame) => navigations.push(frame.url()));
  appendFileSync(join(vault, "contacts", "marta-quiroga.md"), `\n${marker}\n`);

  await expect(page.getByText(marker)).toBeVisible({ timeout: 2_000 });
  expect(navigations).toEqual([]);
});
