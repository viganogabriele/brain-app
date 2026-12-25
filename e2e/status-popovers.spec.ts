import { expect, test, type Locator } from "@playwright/test";
import { MetaSchema, type UpdateStatus } from "../shared/src/index.ts";

const running = "0052ad0".padEnd(40, "0");
const candidate = "e29b97f0a82328e538ebeee15f2e83824a9ef191";

const update: UpdateStatus = {
  configured: true,
  canRequest: true,
  state: "idle",
  runningRevision: running,
  targetRevision: candidate,
  releaseBranch: "main",
  lastCheckedAt: "2026-12-22T10:40:00.000Z",
  lastOutcome: "skipped",
  lastOutcomeAt: "2026-12-22T10:40:00.000Z",
  lastMessage: `Could not verify GitHub main branch for ${candidate}.`,
  pendingRequest: null,
  statusError: null,
};

/** The panel must keep off the edges of the screen, and every box in it off the panel's own. */
async function expectContained(popover: Locator) {
  const screen = popover.page().viewportSize();

  await expect(async () => {
    const panel = await popover.boundingBox();

    if (!panel || !screen) throw new Error("The popover is not visible");

    expect(panel.x).toBeGreaterThanOrEqual(7);
    expect(panel.x + panel.width).toBeLessThanOrEqual(screen.width - 7);

    for (const box of await popover.locator("div, p, dl, dd, button").all()) {
      const bounds = await box.boundingBox();

      if (!bounds) throw new Error("A popover box is not visible");

      expect(bounds.x).toBeGreaterThanOrEqual(panel.x + 12);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(panel.x + panel.width - 12);
    }
  }).toPass({ timeout: 5_000 });
}

test("keeps the update and sync popovers' content inside their panel", async ({
  page,
}, testInfo) => {
  await page.route("**/api/update", (route) => route.fulfill({ json: update }));
  await page.route("**/api/meta", async (route) => {
    const response = await route.fetch();
    const meta = MetaSchema.parse(await response.json());

    await route.fulfill({
      json: { ...meta, sync: { ...meta.sync, remote: true, state: "idle" } },
    });
  });
  // A live sync event carries the server's own state, without a remote, and would hide the sync button.
  await page.route("**/api/events*", (route) => route.abort());
  await page.goto(testInfo.project.name === "phone" ? "/browse" : "/");
  await page.getByRole("button", { name: /^Deployment status/ }).click();
  const popover = page.locator('[data-slot="popover-content"]');
  await expect(popover.getByRole("button", { name: "Update now" })).toBeEnabled();
  await expectContained(popover);
  await popover.screenshot({ path: testInfo.outputPath("update.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);

  await page.locator("button[data-sync-state]:visible").first().click();
  await expectContained(popover);
  await popover.screenshot({ path: testInfo.outputPath("sync.png"), animations: "disabled" });
});
