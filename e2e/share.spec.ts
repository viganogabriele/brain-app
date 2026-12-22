import { expect, test } from "@playwright/test";

test("shares a task with a friend, who answers from a link without an account", async ({
  page,
  browser,
}, testInfo) => {
  const title = `Shared errand ${testInfo.project.name} ${testInfo.repeatEachIndex}.${testInfo.retry}`;
  await page.goto("/tasks");
  await page.getByRole("textbox", { name: "Add a task" }).fill(title);
  await page.keyboard.press("Enter");
  const row = page.locator("[data-task-row]").filter({ hasText: title });
  await row.getByRole("button", { name: `Task actions: ${title}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Share with a friend" }).click();

  const dialog = page.getByRole("dialog", { name: "Share this task" });
  await dialog.getByLabel(/Who is it for/).fill("Marta");
  await dialog.getByRole("button", { name: /^(Copy|Send) link$/ }).click();
  const link = await dialog.getByRole("textbox", { name: "Link to share" }).inputValue();
  expect(link).toMatch(/\/share#[0-9a-f]+$/);

  // Someone else's browser: no session, only the link.
  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(link);
  await expect(guest.getByRole("heading", { name: title })).toBeVisible();
  await guest.getByRole("radio", { name: "In progress" }).check();
  await guest.getByRole("textbox").fill("On my way");
  await guest.getByRole("button", { name: "Send" }).click();
  await expect(guest.getByText(/^Sent/)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(row.getByText("Marta · in progress")).toBeVisible();
  await expect(row.getByText("On my way")).toBeVisible();

  // Once sharing stops, the same link opens nothing.
  await row.getByRole("button", { name: /^Shared\./ }).click();
  await dialog.getByRole("button", { name: "Stop sharing" }).click();
  await expect(dialog.getByRole("button", { name: "Stop sharing" })).toHaveCount(0);
  await guest.reload();
  await expect(guest.getByRole("heading", { name: title })).toHaveCount(0);
  await context.close();
});
