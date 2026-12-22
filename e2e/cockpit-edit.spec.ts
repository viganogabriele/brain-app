import { expect, test } from "@playwright/test";

test("edit mode keeps the page still, shows the save state and undoes a change", async ({
  page,
}) => {
  await page.goto("/");
  const greeting = page.getByRole("heading", { level: 1 }).first();
  await expect(greeting).toBeVisible();
  // Measure edit mode independently of the page entrance and font loading.
  await greeting.evaluate(async (heading) => {
    await heading.ownerDocument.fonts.ready;
    const parents = [heading.closest(".route-enter"), heading.closest(".rise")];
    await Promise.all(
      parents.flatMap(
        (parent) =>
          parent
            ?.getAnimations()
            .map((animation: { finished: Promise<unknown> }) => animation.finished) ?? [],
      ),
    );
  });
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

test("dragging a widget persists its position and undo restores it", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Pointer drag");
  await page.goto("/");
  await page.getByRole("button", { name: "Dashboard actions" }).click();
  await page.getByRole("menuitem", { name: /^Edit layout/ }).click();
  const tasks = page.getByRole("region", { name: "Tasks", exact: true });
  const agenda = page.getByRole("region", { name: "Agenda", exact: true });
  const bar = page.getByRole("region", { name: "Editing this space" });
  const order = page.locator(".dash-grid section:is([aria-label=Tasks], [aria-label=Agenda])");
  await expect(order.first()).toHaveAttribute("aria-label", "Tasks");
  await tasks.getByRole("button", { name: "Drag to move" }).dragTo(agenda, { steps: 12 });
  await expect(bar.getByText(/Saved to/)).toBeVisible();
  await expect(order.first()).toHaveAttribute("aria-label", "Agenda");
  await bar.getByRole("button", { name: /Undo/ }).click();
  await expect(order.first()).toHaveAttribute("aria-label", "Tasks");
  await expect(bar.getByText(/Saved to/)).toBeVisible();
  await page.reload();
  await expect(order.first()).toHaveAttribute("aria-label", "Tasks");
});

test("calendar drag moves one event and rolls back a rejected write", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Pointer drag");
  await page.goto("/c/gatherings?view=calendar");
  const source = page.locator('[data-day="2026-10-24"]');
  const target = page.locator('[data-day="2026-10-23"]');
  const chip = "[data-calendar-event]";
  await expect(source.locator(chip)).toHaveCount(1);
  let rejectWrite: (() => void) | undefined;

  const wait = new Promise<void>((resolve) => {
    rejectWrite = resolve;
  });

  await page.route(
    "**/api/ops/set-field*",
    async (route) => {
      await wait;
      await route.fulfill({
        status: 409,
        json: { error: { code: "conflict", message: "Changed elsewhere" } },
      });
    },
    { times: 1 },
  );
  await source.locator(chip).dragTo(target, { steps: 12 });
  await expect(target.locator(chip)).toHaveCount(1);
  await expect(source.locator(chip)).toHaveCount(0);
  rejectWrite?.();
  await expect(source.locator(chip)).toHaveCount(1);
  await expect(target.locator(chip)).toHaveCount(0);
  await expect(page).toHaveURL(/gatherings/);

  // The next drag goes to the real server. Both directions must survive an index refresh.
  for (const [from, to] of [
    [source, target],
    [target, source],
  ] as const) {
    const saved = page.waitForResponse((response) => response.url().includes("/api/ops/set-field"));

    await from.locator(chip).dragTo(to, { steps: 12 });
    expect((await saved).status()).toBe(200);
    await page.reload();
    await expect(to.locator(chip)).toHaveCount(1);
    await expect(from.locator(chip)).toHaveCount(0);
  }
});
