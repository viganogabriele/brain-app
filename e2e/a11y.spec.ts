import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** WCAG 2.2 AA on the main pages: no serious or critical violation, on desktop and phone. */
const pages = [
  "/",
  "/d/kitchen",
  "/today",
  "/tasks",
  "/issues",
  "/study",
  "/delegations",
  "/c/contacts",
  "/c/books",
  "/c/gatherings?view=calendar",
  "/items/contacts/marta-quiroga.md",
  "/notes",
  "/problems",
  "/browse",
  "/customize",
];

for (const path of pages)
  test(`axe: ${path}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.locator('[role="status"][aria-label^="Loading"]')).toHaveCount(0);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();

    const blocking = results.violations
      .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
      .map(
        (violation) =>
          `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
      );

    expect(blocking).toEqual([]);
  });

test(
  "no console errors or horizontal scroll on the main pages",
  { tag: "@compat" },
  async ({ page }) => {
    // Twelve pages in one test: more than the default 30 s on a slow runner.
    test.setTimeout(120_000);
    const problems: string[] = [];

    page.on("console", (message) => {
      if (message.type() !== "error" && message.type() !== "warning") return;
      const text = message.text();

      // WebKit in Playwright 1.66+ warns on COOP: same-origin pages without COEP; OIDC avatars forbid require-corp.
      if (
        text.includes("Cross-Origin-Embedder-Policy header is missing") &&
        text.includes("SharedArrayBuffer is unavailable")
      )
        return;
      problems.push(text);
    });
    page.on("pageerror", (error) => problems.push(error.message));

    for (const path of pages) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");

      await expect(page.getByRole("main")).toBeVisible();
      await expect(page.locator('[role="status"][aria-label^="Loading"]')).toHaveCount(0);

      const overflow = await page
        .locator("html")
        .evaluate((root) => root.scrollWidth > root.clientWidth + 1);

      expect(overflow, `horizontal scroll on ${path}`).toBe(false);
    }

    expect(problems).toEqual([]);
  },
);
