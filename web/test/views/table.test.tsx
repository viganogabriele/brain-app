import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { chooseOption } from "../choose-option.ts";
import { CollectionTable } from "../../src/components/collection/collection-table.tsx";
import { mediaAt, TestResizeObserver } from "../fixtures.ts";
import { collection, items, mount, FakeEventSource, requestPath, setup } from "./fixtures.tsx";

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("renders compact columns and sorts with empty values last", async () => {
  setup("/c/shelves");
  const table = await screen.findByRole("table", { name: "Shelves" });
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent),
  ).toEqual(["Caption", "Phase", "When", "Actions"]);
  expect(within(table).queryByRole("meter")).toBeNull();
  expect(within(table).queryByLabelText("Private item")).toBeNull();

  const order = () =>
    within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getByRole("link").textContent);

  fireEvent.click(screen.getByRole("button", { name: "Show all fields" }));
  fireEvent.click(within(table).getByRole("button", { name: "Score" }));
  await waitFor(() => expect(order()).toEqual(["Alpha", "Delta", "Beta", "Gamma"]));
  expect(within(table).getAllByRole("columnheader")[1]?.getAttribute("aria-sort")).toBe(
    "ascending",
  );
  fireEvent.click(within(table).getByRole("button", { name: "Score" }));
  await waitFor(() => expect(order()).toEqual(["Beta", "Delta", "Alpha", "Gamma"]));
  fireEvent.click(within(table).getByRole("button", { name: "When" }));
  await waitFor(() => expect(order()).toEqual(["Delta", "Beta", "Alpha", "Gamma"]));
  fireEvent.click(within(table).getByRole("button", { name: "When" }));
  await waitFor(() => expect(order()).toEqual(["Alpha", "Beta", "Delta", "Gamma"]));
});

it("searches field values and filters by declared choices, preserving filters in the URL", async () => {
  const { router } = setup("/c/shelves");
  const table = await screen.findByRole("table");
  fireEvent.change(screen.getByRole("searchbox", { name: "Search collection" }), {
    target: { value: "odd" },
  });
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  expect(within(table).getByRole("link").textContent).toBe("Gamma");
  fireEvent.change(screen.getByRole("searchbox", { name: "Search collection" }), {
    target: { value: "" },
  });
  expect(
    screen.getByRole("button", { name: "Filter and sort" }).getAttribute("aria-expanded"),
  ).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Filter and sort" }));
  await chooseOption("Filter field", "Phase");
  await chooseOption("Filter value", "Second");
  await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(2));
  expect(within(table).getByRole("link").textContent).toBe("Beta");
  expect(router.state.location.search).toMatchObject({ filter: "phase", value: "Second" });
  fireEvent.click(screen.getByRole("button", { name: "Filter and sort" }));
  expect(screen.queryByRole("combobox", { name: "Filter value" })).toBeNull();
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Filter and sort" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
  await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(5));
  expect(router.state.location.search.filter).toBeUndefined();
  expect(router.state.location.search.value).toBeUndefined();
});

it("shows read errors with retry and an empty result", async () => {
  let failed = true;
  setup("/c/shelves", async (input) => {
    if (requestPath(input).includes("/items"))
      return failed
        ? Response.json({ error: { code: "internal", message: "Unavailable" } }, { status: 500 })
        : Response.json([]);
    const { fetchFixture } = await import("./fixtures.tsx");

    return fetchFixture(input);
  });
  expect((await screen.findByRole("alert")).textContent).toContain("Unavailable");
  failed = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
  expect(await screen.findByText("No items in this collection.")).toBeTruthy();
});

it("falls back to Title for the first table header when there is no title field", async () => {
  mount(
    <CollectionTable
      collection={{ ...collection, titleField: null }}
      items={items}
      today="2026-10-20"
      sort="title"
      onSort={() => {}}
    />,
  );
  const table = await screen.findByRole("table");
  expect(within(table).getAllByRole("columnheader")[0]?.textContent).toBe("Title");
});
