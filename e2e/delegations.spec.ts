import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, test } from "@playwright/test";

const REGISTER_REL = "work/polinetwork/delegations.md";

const INITIAL_REGISTER = `# Synthetic team delegation register

## Legacy delegations (10 columns, no Assigned by)

| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ev-venue | eventi | Prenotazione aula autunno | [[marta-quiroga]] | [[tomas-ekberg]], [[lena-okafor]] | planned | 2026-10-08 | Confermare aula con [[sam-oduya]] | Prima bozza orari | https://example.org/aula |

## Extended delegations (11 columns with optional Assigned by)

| ID | Team | Title | Lead | Contributors | Assigned by | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| it-dns | it | Rinnovo record DNS | self | [[marta-quiroga]] | self | in_progress | 2026-10-15 | Verificare TTL | | https://example.org/dns |
| des-poster | design | Locandina laboratorio | [[tomas-ekberg]] | [[ghost-member]] | [[priya-natarajan]] | waiting | 2026-11-20 | Attesa revisione | | |
| adm-statuto | amministrativo | Aggiornamento verbale | [[marta-quiroga]] | [[tomas-ekberg]] | [[marta-quiroga]] | in_progress | 2026-10-18 | Condividere bozza | | |
| soc-recap | social | Recap fotografico | [[marta-quiroga]] | | | done | 2026-09-25 | | Album pubblicato | https://example.org/album |
| broken-row | it | Riga malformata | [[tomas-ekberg]] |
`;

const UPDATED_REGISTER = INITIAL_REGISTER.replace(
  "| Prima bozza orari | https://example.org/aula |",
  "| Aula B1 confermata | https://example.org/aula-b1 |",
);

test("renders Delegations, combinable filters, person cards, live refresh, malformed rows, mobile and keyboard", async ({
  page,
}) => {
  const vault = process.env.E2E_VAULT ?? "";
  const fullPath = join(vault, REGISTER_REL);
  const workDir = join(vault, "work");

  rmSync(workDir, { recursive: true, force: true });

  try {
    // 1. Missing register shows a clear empty state.
    await page.goto("/delegations");
    await expect(page.getByRole("heading", { name: "Delegations", exact: true })).toBeVisible();
    await expect(page.getByText("No delegation register yet")).toBeVisible();

    // 2. Writing the register updates the open view automatically via normal vault refresh.
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, INITIAL_REGISTER, "utf8");

    const overdueRow = page.locator('[data-delegation-id="ev-venue"]');
    await expect(overdueRow).toBeVisible({ timeout: 5_000 });
    await expect(overdueRow).toHaveAttribute("data-urgency", "overdue");
    await expect(overdueRow).toHaveAttribute("data-status", "planned");
    await expect(overdueRow).toContainText("Planned");
    await expect(overdueRow).toContainText("4 days overdue");
    await expect(overdueRow).toContainText("Prima bozza orari");

    // Non-blocking warning for malformed row and unresolved contributor.
    await expect(page.getByText(/warnings in the register/i)).toBeVisible();

    // No horizontal overflow (especially on 390px phone).
    const overflow = await page
      .locator("html")
      .evaluate((root) => root.scrollWidth > root.clientWidth + 1);

    expect(overflow).toBe(false);

    // Quick team filters show All teams plus every dynamic team in the register (including Amministrativo).
    const teamQuickBar = page.getByRole("group", { name: "Filter by team" });
    await expect(teamQuickBar.getByRole("button", { name: /All teams/ })).toBeVisible();
    await expect(teamQuickBar.getByRole("button", { name: /Amministrativo/ })).toBeVisible();
    await expect(teamQuickBar.getByRole("button", { name: /Design/ })).toBeVisible();
    await expect(teamQuickBar.getByRole("button", { name: /Eventi/ })).toBeVisible();
    await expect(teamQuickBar.getByRole("button", { name: /IT/ })).toBeVisible();

    // Assigned by variants: autonomous (adm-statuto, it-dns), another person (des-poster), legacy empty (ev-venue).
    await expect(page.locator('[data-delegation-id="adm-statuto"]')).toContainText("Self-assigned");
    await expect(page.locator('[data-delegation-id="des-poster"]')).toContainText("Assigned by:");
    await expect(page.locator('[data-delegation-id="des-poster"]')).toContainText(
      "Priya Natarajan",
    );
    await expect(overdueRow).not.toContainText("Assigned by:");

    // 3. Combinable filters: person includes lead + contributor, combined with team.
    await page.getByRole("combobox", { name: "Filter by person" }).click();
    await page.getByRole("option", { name: "Marta Quiroga" }).click();
    await expect(page.locator('[data-delegation-id="ev-venue"]')).toBeVisible();
    await expect(page.locator('[data-delegation-id="it-dns"]')).toBeVisible();
    await expect(page.locator('[data-delegation-id="des-poster"]')).toHaveCount(0);

    await teamQuickBar.getByRole("button", { name: /^IT/ }).click();
    await expect(page.locator('[data-delegation-id="it-dns"]')).toBeVisible();
    await expect(page.locator('[data-delegation-id="it-dns"]')).toContainText("You");
    await expect(page.locator('[data-delegation-id="ev-venue"]')).toHaveCount(0);

    // Reset filters and browse history (Storico).
    await page.getByRole("button", { name: "Clear filters" }).click();
    const scopeGroup = page.getByRole("group", { name: "Filter by open or closed" });
    await scopeGroup.getByRole("button", { name: /History/ }).click();
    await expect(page.locator('[data-delegation-id="soc-recap"]')).toBeVisible();
    await expect(page.locator('[data-delegation-id="soc-recap"]')).toHaveAttribute(
      "data-urgency",
      "none",
    );

    // Switch back to Aperti and test keyboard navigation: `/` search, Enter detail, Escape close.
    await scopeGroup.getByRole("button", { name: /Open/ }).click();
    await page.keyboard.press("/");
    const searchBox = page.getByRole("searchbox", { name: "Search delegations" });
    await expect(searchBox).toBeFocused();
    await searchBox.fill("Prenotazione aula");

    const openBtn = page.getByRole("button", {
      name: "Open delegation Prenotazione aula autunno",
    });

    await openBtn.focus();
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("ev-venue");
    await expect(dialog).toContainText("Assigned by");
    await expect(dialog).toContainText("Not recorded");
    await expect(dialog).toContainText("The due date has passed");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // 3b. Switch to By person: alphabetical cross-team load, deadlines, status split, and zero-open wording.
    await searchBox.fill("");
    const viewBar = page.getByRole("group", { name: "View" });
    await viewBar.getByRole("button", { name: /By person/ }).click();

    const workloadGrid = page.getByRole("list", { name: "By person" });
    await expect(workloadGrid).toBeVisible();

    const martaCard = workloadGrid.locator('[data-person-key="path:contacts/marta-quiroga.md"]');
    await expect(martaCard).toContainText("Eventi");
    await expect(martaCard).toContainText("IT");
    await expect(martaCard).toContainText("Amministrativo");
    await expect(martaCard).toContainText("Next due dates");
    await expect(martaCard).toContainText("2 in progress");
    await expect(martaCard).toContainText("1 planned");

    const priyaCard = workloadGrid.locator('[data-person-key="path:contacts/priya-natarajan.md"]');
    await expect(priyaCard).toContainText("No open delegations recorded");
    await expect(priyaCard).not.toContainText("Free");

    // No horizontal overflow in By person either.
    const workloadOverflow = await page
      .locator("html")
      .evaluate((root) => root.scrollWidth > root.clientWidth + 1);

    expect(workloadOverflow).toBe(false);

    // 4. Lead card (Marta Quiroga) shows ev-venue under Leads and it-dns under Contributes.
    await page.goto("/items/contacts/marta-quiroga.md");
    await expect(page.getByRole("heading", { name: "Marta Quiroga" })).toBeVisible();
    const martaSection = page.getByRole("region", { name: "Delegations" });
    await expect(martaSection.locator('[aria-label="Leads"]')).toContainText(
      "Prenotazione aula autunno",
    );
    await expect(martaSection.locator('[aria-label="Contributes"]')).toContainText(
      "Rinnovo record DNS",
    );

    await martaSection
      .getByRole("button", { name: "Open delegation Prenotazione aula autunno" })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Prima bozza orari");
    await page.keyboard.press("Escape");

    // 5. Contributor card (Tomas Ekberg) shows the SAME delegation under Contributes.
    await page.goto("/items/contacts/tomas-ekberg.md");
    await expect(page.getByRole("heading", { name: "Tomas Ekberg" })).toBeVisible();
    const tomasSection = page.getByRole("region", { name: "Delegations" });
    await expect(tomasSection.locator('[aria-label="Contributes"]')).toContainText(
      "Prenotazione aula autunno",
    );

    // 6. Updating Result on disk refreshes the open person page live without reload.
    const navigations: string[] = [];
    page.on("framenavigated", (frame) => navigations.push(frame.url()));

    writeFileSync(fullPath, UPDATED_REGISTER, "utf8");
    await expect(tomasSection).toContainText("Aula B1 confermata", { timeout: 5_000 });
    expect(navigations).toEqual([]);

    await tomasSection
      .getByRole("button", { name: "Open delegation Prenotazione aula autunno" })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Aula B1 confermata");
    await expect(page.getByRole("dialog")).toContainText("example.org/aula-b1");
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
