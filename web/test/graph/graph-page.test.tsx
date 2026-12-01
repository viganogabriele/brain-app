import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { GraphPage } from "../../src/components/graph/graph-page.tsx";
import { PrivateModeProvider } from "../../src/lib/private-mode.tsx";
import { ApiProvider } from "../../src/lib/queries.ts";
import { mediaAt, metaFixture, TestResizeObserver } from "../fixtures.ts";

const graph = {
  nodes: [
    {
      id: "reading/books/alpha.md",
      slug: "alpha",
      title: "Alpha",
      collection: "books",
      linkCount: 2,
      tags: [],
    },
    {
      id: "reading/books/alphabet.md",
      slug: "alphabet",
      title: "Alphabet",
      collection: "books",
      linkCount: 0,
      tags: [],
    },
    {
      id: "recipes/beta.md",
      slug: "beta",
      title: "Beta",
      collection: "recipes",
      linkCount: 1,
      tags: [],
    },
    { id: "gamma.md", slug: "gamma", title: "Gamma", collection: null, linkCount: 1, tags: [] },
  ],
  edges: [
    { source: "reading/books/alpha.md", target: "recipes/beta.md" },
    { source: "gamma.md", target: "reading/books/alpha.md" },
  ],
};

function setup(initial = "/graph") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRootRoute({ component: Outlet });

  const route = createRoute({
    getParentRoute: () => root,
    path: "/graph",
    validateSearch: z.object({ focus: z.string().optional() }),
    component: function GraphRoute() {
      const { focus } = route.useSearch();

      return <GraphPage focus={focus} />;
    },
  });

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: [initial] }),
  });

  render(
    <QueryClientProvider client={client}>
      <ApiProvider
        fetch={async (input) => Response.json(input === "/api/meta" ? metaFixture : graph)}
      >
        <PrivateModeProvider>
          <RouterProvider router={router} />
        </PrivateModeProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );

  return router;
}

function card() {
  return screen.getByRole("complementary", { name: /page/ });
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("graph page", () => {
  it("selects the focused page and follows a new focus in the URL", async () => {
    const router = setup("/graph?focus=reading/books/alpha.md");
    expect(await screen.findByRole("heading", { level: 2, name: "Alpha" })).toBeTruthy();
    expect(within(card()).getByRole("button", { name: /Beta/ })).toBeTruthy();

    await act(() => router.navigate({ to: "/graph", search: { focus: "gamma.md" } }));
    await waitFor(() =>
      expect(within(card()).getByRole("heading", { level: 2 }).textContent).toBe("Gamma"),
    );
  });

  it("counts each connected page once by collection", async () => {
    setup("/graph?focus=reading/books/alpha.md");
    await screen.findByRole("heading", { level: 2, name: "Alpha" });
    const counts = [...card().querySelectorAll("dl > div")].map((row) => row.textContent);
    expect(counts.toSorted()).toEqual(["Notes1", "Recipes1"]);
  });

  it("navigates search results with the keyboard", async () => {
    setup();
    const input = await screen.findByRole("combobox", { name: "Find a page in the graph" });
    fireEvent.change(input, { target: { value: "alph" } });
    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.getAttribute("aria-selected"))).toEqual([
      "true",
      "false",
    ]);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(options[1]?.id);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(within(card()).getByRole("heading", { level: 2 }).textContent).toBe("Alphabet");
    expect(screen.queryByRole("listbox")).toBeNull();

    fireEvent.change(input, { target: { value: "zzz" } });
    expect(screen.getByRole("listbox").textContent).toContain("No visible page matches");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();

    fireEvent.change(input, { target: { value: "beta" } });
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.blur(input);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows a hidden collection again when one of its pages is selected", async () => {
    setup("/graph?focus=reading/books/alpha.md");
    await screen.findByRole("heading", { level: 2, name: "Alpha" });
    const recipes = screen.getByRole("button", { name: /^Recipes/ });
    fireEvent.click(recipes);
    expect(recipes.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(within(card()).getByRole("button", { name: /Beta/ }));
    expect(within(card()).getByRole("heading", { level: 2 }).textContent).toBe("Beta");
    expect(recipes.getAttribute("aria-pressed")).toBe("true");
  });
});
