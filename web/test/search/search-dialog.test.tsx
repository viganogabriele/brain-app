import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { SearchDialog } from "../../src/components/search/search-dialog.tsx";
import { PrivateModeProvider } from "../../src/lib/private-mode.tsx";
import { ApiProvider } from "../../src/lib/queries.ts";
import { SearchDialogProvider, useSearchDialog } from "../../src/lib/search-dialog.tsx";
import { mediaAt, metaFixture, TestResizeObserver } from "../fixtures.ts";

const result = {
  path: "reading/books/the-quiet-garden.md",
  slug: "the-quiet-garden",
  title: "The Quiet Garden",
  collection: "books",
  snippet: "A quiet afternoon",
  score: 1,
};

function Harness() {
  const search = useSearchDialog();

  return (
    <>
      <button onClick={search.open}>Open search</button>
      <SearchDialog />
    </>
  );
}

function setup(
  fetcher: typeof fetch = async (input) =>
    Response.json(input === "/api/meta" ? metaFixture : [result]),
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const root = createRootRoute({
    component: () => (
      <QueryClientProvider client={client}>
        <ApiProvider fetch={fetcher}>
          <PrivateModeProvider>
            <SearchDialogProvider>
              <Harness />
            </SearchDialogProvider>
          </PrivateModeProvider>
        </ApiProvider>
      </QueryClientProvider>
    ),
  });

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });

  render(<RouterProvider router={router} />);

  return { router, client };
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(1200));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("search palette", () => {
  it("groups items and actions", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Open search" }));
    expect(await screen.findByText(result.title)).toBeTruthy();
    expect(screen.getByRole("group", { name: "Items" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Actions" })).toBeTruthy();
    expect(screen.getByText(result.path)).toBeTruthy();
    expect(screen.getByText(result.snippet)).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "quiet garden" } });
    // Go-to actions follow the query, and there is no placeholder "New …" action.
    expect(screen.queryByRole("option", { name: "Go to Books" })).toBeNull();
    expect(screen.queryByRole("option", { name: /^New / })).toBeNull();
  });
  it("navigates Go to actions and item selections", async () => {
    const { router } = setup();
    fireEvent.click(await screen.findByRole("button", { name: "Open search" }));
    fireEvent.click(await screen.findByRole("option", { name: "Go to Books" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/c/books"));
    fireEvent.click(screen.getByRole("button", { name: "Open search" }));
    fireEvent.click(
      within(await screen.findByRole("group", { name: "Items" })).getByRole("option"),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(`/items/${result.path}`));
  });
  it("supports keyboard item navigation", async () => {
    const { router } = setup();
    fireEvent.click(await screen.findByRole("button", { name: "Open search" }));
    await screen.findByText(result.title);
    const input = screen.getByRole("textbox", { name: "Search your vault" });
    fireEvent.keyDown(input, { key: "Home" });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/items/${result.path}`));
  });
  it("shows empty and failed search states", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (input === "/api/meta") return Response.json(metaFixture);

      if (input === "/api/search?q=broken")
        return Response.json({ error: { code: "internal", message: "Failed" } }, { status: 500 });

      return Response.json([]);
    });

    setup(fetcher);
    fireEvent.click(await screen.findByRole("button", { name: "Open search" }));
    expect(await screen.findByText("No items found")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "broken" } });
    expect(await screen.findByText("Could not search your vault.")).toBeTruthy();
  });
  it("debounces queries for 150 ms", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) =>
      Response.json(input === "/api/meta" ? metaFixture : [result]),
    );

    setup(fetcher);
    fireEvent.click(await screen.findByRole("button", { name: "Open search" }));
    await screen.findByText(result.title);
    vi.useFakeTimers();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "qui" } });
    await act(() => vi.advanceTimersByTimeAsync(100));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "quiet" } });
    await act(() => vi.advanceTimersByTimeAsync(149));
    expect(fetcher).not.toHaveBeenCalledWith("/api/search?q=quiet", undefined);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetcher).toHaveBeenCalledWith("/api/search?q=quiet", undefined);
    expect(fetcher).not.toHaveBeenCalledWith("/api/search?q=qui", undefined);
  });
});
