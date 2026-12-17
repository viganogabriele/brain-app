import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, test } from "@playwright/test";

const REGISTER_REL = "work/polinetwork/delegations.md";

const INITIAL_REGISTER = `# Synthetic team delegation register

## Delegations

| ID | Team | Title | Lead | Contributors | Status | Due | Next step | Result | Result link |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ev-venue | eventi | Prenotazione aula autunno | [[marta-quiroga]] | [[tomas-ekberg]], [[lena-okafor]] | planned | 2026-10-08 | Confermare aula con [[sam-oduya]] | Prima bozza orari | https://example.org/aula |
| it-dns | it | Rinnovo record DNS | self | [[marta-quiroga]] | in_progress | 2026-10-15 | Verificare TTL | | https://example.org/dns |
| des-poster | design | Locandina laboratorio | [[tomas-ekberg]] | [[ghost-member]] | waiting | 2026-11-20 | Attesa revisione | | |
| soc-recap | social | Recap fotografico | [[marta-quiroga]] | | done | 2026-09-25 | | Album pubblicato | https://example.org/album |
| broken-row | it | Riga malformata | [[tomas-ekberg]] |
`;

const UPDATED_REGISTER = INITIAL_REGISTER.replace(
  "| Prima bozza orari | https://example.org/aula |",
  "| Aula B1 confermata | https://example.org/aula-b1 |",
);

test("renders Incarichi, combinable filters, person cards, live refresh, malformed rows, mobile and keyboard", async ({
  page,
}) => {
  const vault = process.env.E2E_VAULT ?? "";
  const fullPath = join(vault, REGISTER_REL);
  const workDir = join(vault, "work");

  rmSync(workDir, { recursive: true, force: true });

  try {
    // 1. Missing register shows a clear empty state.
    await page.goto("/delegations");
    await expect(page.getByRole("heading", { name: "Incarichi", exact: true })).toBeVisible();
    await expect(page.getByText("Nessun registro incarichi trovato")).toBeVisible();

    // 2. Writing the register updates the open view automatically via normal vault refresh.
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, INITIAL_REGISTER, "utf8");

    const overdueRow = page.locator('[data-delegation-id="ev-venue"]');
    await expect(overdueRow).toBeVisible({ timeout: 5_000 });
    await expect(overdueRow).toHaveAttribute("data-urgency", "overdue");
    await expect(overdueRow).toHaveAttribute("data-status", "planned");
    await expect(overdueRow).toContainText("Pianificato");
    await expect(overdueRow).toContainText("Scaduto da 4g");
    await expect(overdueRow).toContainText("Prima bozza orari");

    // Non-blocking warning for malformed row and unresolved contributor.
    await expect(page.getByText(/avvisi nel registro/i)).toBeVisible();

    // No horizontal overflow (especially on 390px phone).
    const overflow = await page
      .locator("html")
      .evaluate((root) => root.scrollWidth > root.clientWidth + 1);

    expect(overflow).toBe(false);

    // 3. Combinable filters: person includes lead + contributor, combined with team.
    await page.getByRole("combobox", { name: "Filtra per persona" }).click();
    await page.getByRole("option", { name: "Marta Quiroga" }).click();
    await expect(page.locator('[data-delegation-id="ev-venue"]')).toBeVisible();
    await expect(page.locator('[data-delegation-id="it-dns"]')).toBeVisible();
    await expect(page.locator('[data-delegation-id="des-poster"]')).toHaveCount(0);

    await page.getByRole("combobox", { name: "Filtra per team" }).click();
    await page.getByRole("option", { name: "IT" }).click();
    await expect(page.locator('[data-delegation-id="it-dns"]')).toBeVisible();
    await expect(page.locator('[data-delegation-id="it-dns"]')).toContainText("Tu (self)");
    await expect(page.locator('[data-delegation-id="ev-venue"]')).toHaveCount(0);

    // Reset filters and browse history (Storico).
    await page.getByRole("button", { name: "Azzera filtri" }).click();
    const scopeGroup = page.getByRole("group", { name: "Filtra incarichi per stato apertura" });
    await scopeGroup.getByRole("button", { name: /Storico/ }).click();
    await expect(page.locator('[data-delegation-id="soc-recap"]')).toBeVisible();
    await expect(page.locator('[data-delegation-id="soc-recap"]')).toHaveAttribute(
      "data-urgency",
      "none",
    );

    // Switch back to Aperti and test keyboard navigation: `/` search, Enter detail, Escape close.
    await scopeGroup.getByRole("button", { name: /Aperti/ }).click();
    await page.keyboard.press("/");
    const searchBox = page.getByRole("searchbox", { name: "Cerca incarichi" });
    await expect(searchBox).toBeFocused();
    await searchBox.fill("Prenotazione aula");

    const openBtn = page.getByRole("button", {
      name: "Apri dettaglio incarico Prenotazione aula autunno",
    });

    await openBtn.focus();
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("ev-venue");
    await expect(dialog).toContainText("Scadenza superata");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // 4. Lead card (Marta Quiroga) shows ev-venue under Guida and it-dns under Contribuisce.
    await page.goto("/items/contacts/marta-quiroga.md");
    await expect(page.getByRole("heading", { name: "Marta Quiroga" })).toBeVisible();
    const martaSection = page.getByRole("region", { name: "Incarichi" });
    await expect(martaSection.locator('[aria-label="Guida"]')).toContainText(
      "Prenotazione aula autunno",
    );
    await expect(martaSection.locator('[aria-label="Contribuisce"]')).toContainText(
      "Rinnovo record DNS",
    );

    await martaSection
      .getByRole("button", { name: "Apri dettaglio incarico Prenotazione aula autunno" })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Prima bozza orari");
    await page.keyboard.press("Escape");

    // 5. Contributor card (Tomas Ekberg) shows the SAME delegation under Contribuisce.
    await page.goto("/items/contacts/tomas-ekberg.md");
    await expect(page.getByRole("heading", { name: "Tomas Ekberg" })).toBeVisible();
    const tomasSection = page.getByRole("region", { name: "Incarichi" });
    await expect(tomasSection.locator('[aria-label="Contribuisce"]')).toContainText(
      "Prenotazione aula autunno",
    );

    // 6. Updating Result on disk refreshes the open person page live without reload.
    const navigations: string[] = [];
    page.on("framenavigated", (frame) => navigations.push(frame.url()));

    writeFileSync(fullPath, UPDATED_REGISTER, "utf8");
    await expect(tomasSection).toContainText("Aula B1 confermata", { timeout: 5_000 });
    expect(navigations).toEqual([]);

    await tomasSection
      .getByRole("button", { name: "Apri dettaglio incarico Prenotazione aula autunno" })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Aula B1 confermata");
    await expect(page.getByRole("dialog")).toContainText("example.org/aula-b1");
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
