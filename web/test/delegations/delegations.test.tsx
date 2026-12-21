import { DelegationRegisterSchema, ItemDetailSchema, type DelegationRegister } from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { ApiProvider } from "../../src/lib/queries.ts";
import { routeTree } from "../../src/routeTree.gen.ts";
import { chooseOption } from "../choose-option.ts";
import { FakeEventSource, mediaAt, metaFixture, TestResizeObserver } from "../fixtures.ts";

let eventSources: FakeEventSource[] = [];

class TrackedEventSource extends FakeEventSource {
  constructor(url: string) {
    super(url);
    eventSources.push(this);
  }
}

beforeEach(() => {
  eventSources = [];
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", TrackedEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const cockpitFixture = {
  theme: { path: ".brain/theme.md", source: "", hash: null, exists: false },
  dashboards: [
    {
      path: ".brain/dashboards/home.md",
      source: "---\ntitle: Home\n---\n",
      hash: null,
      exists: false,
    },
  ],
};

function makeRegister(overrides: Partial<DelegationRegister> = {}): DelegationRegister {
  return DelegationRegisterSchema.parse({
    found: true,
    sources: ["work/org-ops/delegations.md"],
    items: [
      {
        id: "ev-venue",
        team: "eventi",
        title: "Prenotazione aula autunno",
        lead: {
          kind: "person",
          raw: "[[marta-quiroga]]",
          target: "marta-quiroga",
          slug: "marta-quiroga",
          label: "Marta Quiroga",
          path: "contacts/marta-quiroga.md",
          resolved: true,
        },
        contributors: [
          {
            kind: "person",
            raw: "[[jonas-weber]]",
            target: "jonas-weber",
            slug: "jonas-weber",
            label: "Jonas Weber",
            path: "contacts/jonas-weber.md",
            resolved: true,
          },
        ],
        status: "planned",
        due: "2026-10-15",
        nextStep: "Confermare disponibilita sala con [[jonas-weber]]",
        result: "Prima bozza calendario",
        resultLink: {
          kind: "url",
          raw: "https://example.org/aula",
          url: "https://example.org/aula",
          label: "example.org/aula",
        },
        sourcePath: "work/org-ops/delegations.md",
        line: 5,
        private: false,
        links: [
          {
            target: "jonas-weber",
            path: "contacts/jonas-weber.md",
            title: "Jonas Weber",
          },
        ],
      },
      {
        id: "it-dns",
        team: "it",
        title: "Rinnovo record DNS",
        lead: { kind: "self", raw: "self" },
        contributors: [
          {
            kind: "person",
            raw: "[[marta-quiroga]]",
            target: "marta-quiroga",
            slug: "marta-quiroga",
            label: "Marta Quiroga",
            path: "contacts/marta-quiroga.md",
            resolved: true,
          },
        ],
        status: "in_progress",
        due: "2026-10-23",
        nextStep: "Verificare propagazione",
        result: null,
        resultLink: null,
        sourcePath: "work/org-ops/delegations.md",
        line: 6,
        private: false,
        links: [],
      },
      {
        id: "des-poster",
        team: "design",
        title: "Locandina workshop",
        lead: {
          kind: "person",
          raw: "[[jonas-weber]]",
          target: "jonas-weber",
          slug: "jonas-weber",
          label: "Jonas Weber",
          path: "contacts/jonas-weber.md",
          resolved: true,
        },
        contributors: [
          {
            kind: "person",
            raw: "[[ghost-member]]",
            target: "ghost-member",
            slug: "ghost-member",
            label: "Ghost Member",
            path: null,
            resolved: false,
          },
        ],
        status: "waiting",
        due: "2026-11-12",
        nextStep: "Attesa approvazione bozza",
        result: null,
        resultLink: null,
        sourcePath: "work/org-ops/delegations.md",
        line: 7,
        private: false,
        links: [],
      },
      {
        id: "soc-recap",
        team: "social",
        title: "Recap fotografico settembre",
        lead: {
          kind: "person",
          raw: "[[marta-quiroga]]",
          target: "marta-quiroga",
          slug: "marta-quiroga",
          label: "Marta Quiroga",
          path: "contacts/marta-quiroga.md",
          resolved: true,
        },
        contributors: [],
        status: "done",
        due: "2026-10-01",
        nextStep: null,
        result: "Album pubblicato online",
        resultLink: null,
        sourcePath: "work/org-ops/delegations.md",
        line: 8,
        private: false,
        links: [],
      },
    ],
    warnings: [
      {
        sourcePath: "work/org-ops/delegations.md",
        line: 9,
        code: "malformed-row",
        message: "Expected 10 columns, found 4",
        rowId: "broken-row",
      },
    ],
    ...overrides,
  });
}

function makeContactDetail(slug: string, title: string) {
  return ItemDetailSchema.parse({
    path: `contacts/${slug}.md`,
    slug,
    title,
    collection: "contacts",
    fields: { name: title },
    private: false,
    readonly: false,
    hash: `hash-${slug}`,
    linkCount: 1,
    body: `# ${title}\n`,
    source: `# ${title}\n`,
    frontmatterError: null,
    links: [],
    linked: [],
    problems: [],
    history: [],
  });
}

function setup(path: string, getRegister: () => DelegationRegister) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  const contacts = new Map([
    ["contacts/marta-quiroga.md", makeContactDetail("marta-quiroga", "Marta Quiroga")],
    ["contacts/jonas-weber.md", makeContactDetail("jonas-weber", "Jonas Weber")],
    ["contacts/priya-natarajan.md", makeContactDetail("priya-natarajan", "Priya Natarajan")],
  ]);

  const fetcher: typeof fetch = async (input) => {
    const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : input;

    const url = new URL(raw, "http://localhost");

    if (url.pathname === "/api/cockpit") return Response.json(cockpitFixture);

    if (url.pathname === "/api/meta") return Response.json(metaFixture);

    if (url.pathname === "/api/delegations") return Response.json(getRegister());

    if (url.pathname === "/api/issues" || url.pathname === "/api/tasks") return Response.json([]);

    if (url.pathname.startsWith("/api/items/")) {
      const itemPath = decodeURIComponent(url.pathname.slice("/api/items/".length));
      const detail = contacts.get(itemPath);

      if (detail) return Response.json(detail);

      return Response.json({ error: { code: "not-found", message: "Not found" } }, { status: 404 });
    }

    return Response.json([]);
  };

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient: client },
    defaultPendingMinMs: 0,
  });

  const view = render(
    <QueryClientProvider client={client}>
      <ApiProvider fetch={fetcher}>
        <RouterProvider router={router} />
      </ApiProvider>
    </QueryClientProvider>,
  );

  return { client, router, ...view };
}

describe("Incarichi view and person sections", () => {
  it("renders dynamic teams, combinable filters, overdue highlighting without status change, and history", async () => {
    const register = makeRegister();
    setup("/delegations", () => register);

    await screen.findByRole("heading", { name: "Incarichi" });

    // Overdue open item is highlighted while staying in status "planned" (Pianificato).
    const overdueRow = document.querySelector('[data-delegation-id="ev-venue"]');
    expect(overdueRow).not.toBeNull();
    expect(overdueRow?.getAttribute("data-urgency")).toBe("overdue");
    expect(overdueRow?.getAttribute("data-status")).toBe("planned");
    expect(overdueRow?.textContent).toContain("Pianificato");
    expect(overdueRow?.textContent).toContain("Scaduto da 5g");
    expect(overdueRow?.textContent).toContain("Prima bozza calendario");

    // Non-blocking warning from malformed row is disclosed without blocking valid items.
    expect(screen.getByText("1 avviso nel registro")).toBeTruthy();

    // Person filter matches both lead (ev-venue) and contributor (it-dns) for Marta Quiroga.
    await chooseOption("Filtra per persona", "Marta Quiroga");
    expect(document.querySelector('[data-delegation-id="ev-venue"]')).not.toBeNull();
    expect(document.querySelector('[data-delegation-id="it-dns"]')).not.toBeNull();
    expect(document.querySelector('[data-delegation-id="des-poster"]')).toBeNull();

    // Combine with Team filter: IT leaves only the row where Marta contributes and self leads.
    await userEvent.click(
      within(screen.getByRole("group", { name: "Filtri rapidi per team" })).getByRole("button", {
        name: /^IT/,
      }),
    );
    expect(document.querySelector('[data-delegation-id="it-dns"]')).not.toBeNull();
    expect(document.querySelector('[data-delegation-id="ev-venue"]')).toBeNull();
    expect(document.querySelector('[data-delegation-id="it-dns"]')?.textContent).toContain(
      "Tu (self)",
    );

    // Clear filters and filter by Tu (self).
    await userEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    await chooseOption("Filtra per persona", "Tu (self)");
    expect(document.querySelector('[data-delegation-id="it-dns"]')).not.toBeNull();
    expect(document.querySelector('[data-delegation-id="ev-venue"]')).toBeNull();

    // Clear filters and switch to Storico to inspect completed delegations.
    await userEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    const scopeBar = screen.getByRole("group", { name: "Filtra incarichi per stato apertura" });
    await userEvent.click(within(scopeBar).getByRole("button", { name: /Storico/ }));
    const doneRow = document.querySelector('[data-delegation-id="soc-recap"]');
    expect(doneRow).not.toBeNull();
    expect(doneRow?.getAttribute("data-urgency")).toBe("none");
    expect(doneRow?.textContent).toContain("Album pubblicato online");
  });

  it("opens the same detail dialog from lead and contributor cards and refreshes live on SSE", async () => {
    let register = makeRegister();
    const { router } = setup("/items/contacts/marta-quiroga.md", () => register);

    await screen.findByRole("heading", { name: "Marta Quiroga" });
    const section = await screen.findByRole("region", { name: "Incarichi" });

    // Marta leads ev-venue (Guida) and contributes to it-dns (Contribuisce).
    const guidaGroup = section.querySelector('[aria-label="Guida"]');
    const contribuisceGroup = section.querySelector('[aria-label="Contribuisce"]');
    expect(guidaGroup?.textContent).toContain("Prenotazione aula autunno");
    expect(contribuisceGroup?.textContent).toContain("Rinnovo record DNS");

    // Open shared detail from Lead card.
    await userEvent.click(
      within(section).getByRole("button", {
        name: "Apri dettaglio incarico Prenotazione aula autunno",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("ev-venue");
    expect(dialog.textContent).toContain("non che l’incarico sia già stato accettato");
    expect(dialog.textContent).toContain("Scadenza superata");

    // Simulate Dot updating Result on disk -> SSE index event refreshes open dialog live!
    register = makeRegister({
      items: register.items.map((entry) =>
        entry.id === "ev-venue" ? { ...entry, result: "Aula B1 confermata" } : entry,
      ),
    });

    act(() => {
      eventSources
        .at(-1)
        ?.emit(
          "index",
          JSON.stringify({ type: "index", version: 5, changed: ["work/org-ops/delegations.md"] }),
        );
    });

    await waitFor(() =>
      expect(screen.getByRole("dialog").textContent).toContain("Aula B1 confermata"),
    );

    // Close with Escape and navigate to Contributor card (Jonas Weber).
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await act(async () => {
      await router.navigate({
        to: "/items/$",
        params: { _splat: "contacts/jonas-weber.md" },
      });
    });

    await screen.findByRole("heading", { name: "Jonas Weber" });
    const jonasSection = await screen.findByRole("region", { name: "Incarichi" });
    const jonasContribuisce = jonasSection.querySelector('[aria-label="Contribuisce"]');
    expect(jonasContribuisce?.textContent).toContain("Prenotazione aula autunno");
    expect(jonasContribuisce?.textContent).toContain("Aula B1 confermata");

    // Open the exact same detail from Contributor card.
    await userEvent.click(
      within(jonasSection).getByRole("button", {
        name: "Apri dettaglio incarico Prenotazione aula autunno",
      }),
    );
    const contributorDialog = await screen.findByRole("dialog");
    expect(contributorDialog.textContent).toContain("ev-venue");
    expect(contributorDialog.textContent).toContain("Aula B1 confermata");
  });

  it("shows a clear empty state when no register is present and supports keyboard shortcuts", async () => {
    const empty: DelegationRegister = { found: false, sources: [], items: [], warnings: [] };
    const { router } = setup("/", () => empty);

    await screen.findByRole("navigation", { name: "Main navigation" });

    // Keyboard chord `g l` navigates to Incarichi.
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "l" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/delegations"));

    await screen.findByText("Nessun registro incarichi trovato");
    expect(screen.getByRole("button", { name: "Mostra file privati" })).toBeTruthy();
  });

  it("supports quick team filters, Assigned by variants (other, autonomous, legacy), and non-ranked cross-team person workload", async () => {
    const priya = {
      kind: "person" as const,
      raw: "[[priya-natarajan]]",
      target: "priya-natarajan",
      slug: "priya-natarajan",
      label: "Priya Natarajan",
      path: "contacts/priya-natarajan.md",
      resolved: true,
    };

    const marta = {
      kind: "person" as const,
      raw: "[[marta-quiroga]]",
      target: "marta-quiroga",
      slug: "marta-quiroga",
      label: "Marta Quiroga",
      path: "contacts/marta-quiroga.md",
      resolved: true,
    };

    const jonas = {
      kind: "person" as const,
      raw: "[[jonas-weber]]",
      target: "jonas-weber",
      slug: "jonas-weber",
      label: "Jonas Weber",
      path: "contacts/jonas-weber.md",
      resolved: true,
    };

    const register = makeRegister({
      items: [
        // Legacy record without assignedBy (origin unknown -> never attributed to self).
        {
          id: "ev-legacy",
          team: "eventi",
          title: "Prenotazione aula legacy",
          lead: marta,
          contributors: [jonas],
          assignedBy: null,
          status: "planned",
          due: "2026-10-15",
          nextStep: "Confermare sala",
          result: null,
          resultLink: null,
          sourcePath: "work/org-ops/delegations.md",
          line: 5,
          private: false,
          links: [],
        },
        // Autonomous IT assignment taken on by Marta -> engages Marta on two teams (Eventi + IT).
        {
          id: "it-auto",
          team: "it",
          title: "Monitoraggio certificati TLS",
          lead: marta,
          contributors: [],
          assignedBy: marta,
          status: "in_progress",
          due: "2026-10-23",
          nextStep: "Verificare rinnovo automatico",
          result: null,
          resultLink: null,
          sourcePath: "work/org-ops/delegations.md",
          line: 6,
          private: false,
          links: [],
        },
        // Design assignment assigned by Priya to Jonas (Priya has 0 open execution items).
        {
          id: "des-assigned",
          team: "design",
          title: "Template grafiche autunno",
          lead: jonas,
          contributors: [],
          assignedBy: priya,
          status: "in_progress",
          due: "2026-10-27",
          nextStep: "Consegnare file Figma",
          result: null,
          resultLink: null,
          sourcePath: "work/org-ops/delegations.md",
          line: 7,
          private: false,
          links: [],
        },
        // Transversal administrative assignment.
        {
          id: "adm-statuto",
          team: "amministrativo",
          title: "Verbale consiglio annuale",
          lead: { kind: "self", raw: "self" },
          contributors: [marta],
          assignedBy: { kind: "self", raw: "self" },
          status: "planned",
          due: "2026-11-05",
          nextStep: "Raccogliere firme",
          result: null,
          resultLink: null,
          sourcePath: "work/org-ops/delegations.md",
          line: 8,
          private: false,
          links: [],
        },
      ],
      warnings: [],
    });

    const { router } = setup("/delegations", () => register);
    await screen.findByRole("heading", { name: "Incarichi" });

    // Quick team filters include "Tutti i team" and every dynamic team including transversal "Amministrativo".
    const teamBar = screen.getByRole("group", { name: "Filtri rapidi per team" });
    expect(within(teamBar).getByRole("button", { name: /Tutti i team/ })).toBeTruthy();
    expect(within(teamBar).getByRole("button", { name: /Amministrativo/ })).toBeTruthy();
    expect(within(teamBar).getByRole("button", { name: /Design/ })).toBeTruthy();
    expect(within(teamBar).getByRole("button", { name: /Eventi/ })).toBeTruthy();
    expect(within(teamBar).getByRole("button", { name: /IT/ })).toBeTruthy();

    // Assigned-by variants in list rows:
    const legacyRow = document.querySelector('[data-delegation-id="ev-legacy"]');
    expect(legacyRow?.textContent).not.toContain("Assegnato da:");
    expect(legacyRow?.textContent).not.toContain("Preso in carico autonomamente");

    const autoRow = document.querySelector('[data-delegation-id="it-auto"]');
    expect(autoRow?.textContent).toContain("Preso in carico autonomamente");

    const assignedRow = document.querySelector('[data-delegation-id="des-assigned"]');
    expect(assignedRow?.textContent).toContain("Assegnato da:");
    expect(assignedRow?.textContent).toContain("Priya Natarajan");

    // Detail dialog for legacy row explicitly shows "Non indicato" for Assegnato da (never self).
    await userEvent.click(
      screen.getByRole("button", { name: "Apri dettaglio incarico Prenotazione aula legacy" }),
    );
    const legacyDialog = await screen.findByRole("dialog");
    expect(legacyDialog.textContent).toContain("Assegnato da");
    expect(legacyDialog.textContent).toContain("Non indicato");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Quick team filter works for transversal "Amministrativo" and toggles back to "Tutti i team".
    await userEvent.click(within(teamBar).getByRole("button", { name: /Amministrativo/ }));
    expect(document.querySelector('[data-delegation-id="adm-statuto"]')).not.toBeNull();
    expect(document.querySelector('[data-delegation-id="it-auto"]')).toBeNull();
    await userEvent.click(within(teamBar).getByRole("button", { name: /Tutti i team/ }));
    expect(document.querySelector('[data-delegation-id="it-auto"]')).not.toBeNull();

    // Switch to "Carico per persona" (informational alphabetical workload across all teams).
    const viewBar = screen.getByRole("group", { name: "Modalità vista incarichi" });
    await userEvent.click(within(viewBar).getByRole("button", { name: /Carico per persona/ }));

    const workloadGrid = await screen.findByRole("list", { name: "Carico per persona" });
    const cards = Array.from(workloadGrid.querySelectorAll("[data-workload-card]"));

    // Alphabetical order (self, then Jonas, Marta, Priya) — not sorted by load count.
    expect(cards.map((card) => card.getAttribute("data-person-key"))).toEqual([
      "self",
      "path:contacts/jonas-weber.md",
      "path:contacts/marta-quiroga.md",
      "path:contacts/priya-natarajan.md",
    ]);

    // Marta spans multiple teams (Amministrativo, Eventi, IT), distinguishes Guida vs Contribuisce,
    // distinguishes Pianificato vs In corso, and highlights Prossime scadenze.
    const martaCard = workloadGrid.querySelector(
      '[data-person-key="path:contacts/marta-quiroga.md"]',
    );

    expect(martaCard).not.toBeNull();
    expect(martaCard?.textContent).toContain("Eventi");
    expect(martaCard?.textContent).toContain("IT");
    expect(martaCard?.textContent).toContain("Amministrativo");
    expect(martaCard?.textContent).toContain("1 in corso");
    expect(martaCard?.textContent).toContain("2 pianificati");
    expect(martaCard?.textContent).toContain("Prossime scadenze");
    expect(martaCard?.querySelector('[data-workload-role="leading"]')?.textContent).toContain(
      "Monitoraggio certificati TLS",
    );
    expect(martaCard?.querySelector('[data-workload-role="contributing"]')?.textContent).toContain(
      "Verbale consiglio annuale",
    );

    // Priya only assigned a Design task to Jonas -> shows "Nessun incarico aperto registrato", never "Libero".
    const priyaCard = workloadGrid.querySelector(
      '[data-person-key="path:contacts/priya-natarajan.md"]',
    );

    expect(priyaCard).not.toBeNull();
    expect(priyaCard?.textContent).toContain("Nessun incarico aperto registrato");
    expect(priyaCard?.textContent).not.toContain("Libero");

    // Opening Priya's person card also says "Nessun incarico aperto registrato" and shows "Assegnati ad altri".
    await act(async () => {
      await router.navigate({
        to: "/items/$",
        params: { _splat: "contacts/priya-natarajan.md" },
      });
    });

    await screen.findByRole("heading", { name: "Priya Natarajan" });
    const priyaSection = await screen.findByRole("region", { name: "Incarichi" });
    expect(priyaSection.textContent).toContain("Nessun incarico aperto registrato");
    expect(priyaSection.textContent).not.toContain("Libero");
    expect(priyaSection.querySelector('[aria-label="Assegnati ad altri"]')?.textContent).toContain(
      "Template grafiche autunno",
    );
  });
});
