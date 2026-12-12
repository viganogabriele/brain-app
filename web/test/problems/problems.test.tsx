import type { Problem } from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { ProblemsPage } from "../../src/components/problems/problems-page.tsx";
import { PrivateModeProvider } from "../../src/lib/private-mode.tsx";
import { ApiProvider, queryKeys } from "../../src/lib/queries.ts";
import { mediaAt } from "../fixtures.ts";

const problems: Problem[] = [
  {
    id: "a",
    path: "reading/books/the-quiet-garden.md",
    kind: "frontmatter",
    message: "Header needs repair",
    line: 2,
    field: "rating",
  },
  {
    id: "b",
    path: "reading/books/the-quiet-garden.md",
    kind: "unresolved-link",
    message: "Missing target",
    line: 7,
    field: null,
  },
  { id: "c", path: null, kind: "check", message: "Check failed", line: null, field: null },
];

function setup(fetcher: typeof fetch = async () => Response.json(problems)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const root = createRootRoute({
    component: () => (
      <QueryClientProvider client={client}>
        <ApiProvider fetch={fetcher}>
          <PrivateModeProvider>
            <ProblemsPage />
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

beforeEach(() => vi.stubGlobal("matchMedia", mediaAt(1200)));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Problems", () => {
  it("groups by path and includes Other, line and field", async () => {
    setup();
    const file = await screen.findByRole("region", { name: problems[0]?.path ?? "" });
    expect(within(file).getAllByRole("listitem")).toHaveLength(2);
    expect(within(file).getByRole("link").getAttribute("href")).toBe(
      "/items/reading/books/the-quiet-garden.md",
    );
    expect(within(file).getByText("Line 2 · Field: rating")).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Other" })).getByText("Check failed"),
    ).toBeTruthy();
  });
  it("filters by kind and shows counts", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Frontmatter 1" }));
    expect(screen.queryByText("Missing target")).toBeNull();
    expect(screen.queryByRole("region", { name: "Other" })).toBeNull();
    expect(screen.getByText("Header needs repair")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All 3" }));
    expect(screen.getByText("Check failed")).toBeTruthy();
  });
  it("falls back to All when the filtered kind's last problem is fixed", async () => {
    const { client } = setup();
    fireEvent.click(await screen.findByRole("button", { name: "Frontmatter 1" }));
    act(() => {
      client.setQueryData(
        queryKeys.problems(false),
        problems.filter((problem) => problem.kind !== "frontmatter"),
      );
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "All 2" }).getAttribute("aria-pressed")).toBe(
        "true",
      ),
    );
    expect(screen.getByText("Missing target")).toBeTruthy();
    expect(screen.getByText("Check failed")).toBeTruthy();
  });
  it("shows the empty state", async () => {
    setup(async () => Response.json([]));
    expect(await screen.findByText("No problems")).toBeTruthy();
  });
  it("shows an error and allows retry", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ error: { code: "internal", message: "Failed" } }, { status: 500 }),
      )
      .mockImplementation(async () => Response.json([]));

    setup(fetcher);
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
    expect(await screen.findByText("No problems")).toBeTruthy();
  });
});
