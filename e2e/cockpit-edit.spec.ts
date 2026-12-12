import { expect, test } from "@playwright/test";

test("edit mode keeps the page still, shows the save state and undoes a change", async ({
  page,
}) => {
  await page.goto("/");
  const greeting = page.getByRole("heading", { level: 1 }).first();
  await expect(greeting).toBeVisible();
  const before = await greeting.boundingBox();

  await page.keyboard.press("e");
  const bar = page.getByRole("region", { name: "Editing this space" });
  await expect(bar).toBeVisible();

  // The bar floats on screen, and entering edit mode moved nothing.
  const box = await bar.boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport && box.y + box.height <= viewport.height).toBe(true);
  expect(Math.abs(((await greeting.boundingBox())?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(1);

  // Duplicating is offered at every width (narrow widgets hide the size buttons).
  const tasks = page.getByRole("region", { name: "Tasks" });
  await expect(tasks).toHaveCount(1);
  await tasks.getByRole("button", { name: "Duplicate" }).click();
  await expect(bar.getByText(/Saved to/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Tasks" })).toHaveCount(2);

  await bar.getByRole("button", { name: /Undo/ }).click();
  await expect(page.getByRole("region", { name: "Tasks" })).toHaveCount(1);
  await expect(bar.getByRole("button", { name: /Undo/ })).toBeDisabled();
  await expect(bar.getByText(/Saved to/)).toBeVisible();
  await bar.getByRole("button", { name: "Done" }).click();
  await expect(bar).toBeHidden();
});
