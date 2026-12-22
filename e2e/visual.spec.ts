import { expect, test, type Browser, type Page } from "@playwright/test";

import { FIXED_NOW } from "../playwright.config.ts";

/** Visual regression of the main pages at 1440 and 390 px, on a frozen clock with animations off. */
const pages = [
  { name: "dashboard", path: "/", ready: "Tasks" },
  { name: "today", path: "/today", ready: "Coming up" },
  { name: "tasks", path: "/tasks", ready: "New list" },
  { name: "collection", path: "/c/contacts", ready: "Marta Quiroga" },
  { name: "item", path: "/items/contacts/marta-quiroga.md", ready: "Properties" },
] as const;

const widths = [
  { label: "1440", viewport: { width: 1440, height: 900 }, mobile: false },
  { label: "390", viewport: { width: 390, height: 844 }, mobile: true },
] as const;

async function open(browser: Browser, width: (typeof widths)[number]): Promise<Page> {
  const context = await browser.newContext({
    viewport: width.viewport,
    deviceScaleFactor: 1,
    isMobile: width.mobile,
    hasTouch: width.mobile,
    reducedMotion: "reduce",
  });

  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(FIXED_NOW));

  return page;
}

for (const width of widths)
  for (const target of pages)
    test(`${target.name} at ${width.label}px`, async ({ browser }) => {
      const page = await open(browser, width);

      await page.goto(target.path);
      await expect(
        page.getByText(target.ready, { exact: false }).filter({ visible: true }).first(),
      ).toBeVisible();
      await page.waitForLoadState("networkidle");
      // Fonts and skeletons settle before the picture.
      await page.evaluate("document.fonts.ready");
      await expect(page.locator('[role="status"][aria-label^="Loading"]')).toHaveCount(0);
      await expect(page).toHaveScreenshot(`${target.name}-${width.label}.png`);
      await page.context().close();
    });
