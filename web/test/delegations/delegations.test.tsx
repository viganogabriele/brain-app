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
    await chooseOption("Filtra per team", "IT");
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
});
