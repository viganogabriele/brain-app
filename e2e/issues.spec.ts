import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

test("creates, promotes, converts to task, archives and filters internal issues end-to-end", async ({
  page,
}, testInfo) => {
  const vault = process.env.E2E_VAULT ?? "";
  const suffix = testInfo.project.name;
  const ideaTitle = `Explore offline cache ${suffix}`;

  await page.goto("/items/reading/books/the-quiet-garden.md");
  await expect(page.getByRole("heading", { name: "The Quiet Garden" })).toBeVisible();

  // Open the More actions menu and create an internal issue on this item.
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Add internal issue" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Issue title" }).fill(ideaTitle);
  await dialog
    .getByRole("textbox", { name: "Issue description" })
    .fill("Saved in the vault so AI agents can pick it up too.");
  await dialog.getByRole("button", { name: "Create issue" }).click();

  // Dedicated Internal issues section now renders on the item page.
  const section = page.getByRole("region", { name: "Internal issues" });
  await expect(section.getByText("Ideas to evaluate")).toBeVisible();
  await expect(section.getByText(ideaTitle)).toBeVisible();

  // Verify the markdown file exists in .brain/issues inside the vault.
  const issueDir = join(vault, ".brain", "issues", "the-quiet-garden");
  expect(existsSync(issueDir)).toBe(true);

  const filePath = join(issueDir, `explore-offline-cache-${suffix}.md`);
  expect(existsSync(filePath)).toBe(true);
  expect(readFileSync(filePath, "utf8")).toContain("status: evaluating");

  // Promote idea from To evaluate -> To do.
  await section.getByRole("button", { name: `Move ${ideaTitle} to To do` }).click();
  await expect(section.getByText("Actionable work")).toBeVisible();
  expect(readFileSync(filePath, "utf8")).toContain("status: todo");

  // Convert issue to a task.
  await section.getByRole("button", { name: `Convert ${ideaTitle} to task` }).click();
  const convertDialog = page.getByRole("dialog");
  await convertDialog.getByRole("button", { name: "Create task" }).click();
  await expect(section.getByRole("link", { name: "In tasks" })).toBeVisible();

  // Verify it appears in the global Issues view with search.
  await page.goto("/issues");
  await expect(page.getByRole("heading", { name: "Issues", exact: true })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search issues" }).fill(ideaTitle);
  await expect(page.getByText(ideaTitle)).toBeVisible();

  // Archive from the global view and verify it moves to Archived.
  await page.getByRole("button", { name: `More actions for ${ideaTitle}` }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(page.getByRole("button", { name: ideaTitle, exact: true })).toHaveCount(0);
  const stageGroup = page.getByRole("group", { name: "Filter issues by stage" });
  await stageGroup.getByRole("button", { name: /Archived/ }).click();
  await expect(page.getByRole("button", { name: ideaTitle, exact: true })).toBeVisible();

  // Verify the converted task appears in Tasks.
  await page.goto("/tasks");
  await expect(page.getByText(ideaTitle)).toBeVisible();
});
