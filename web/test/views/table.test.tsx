import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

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

it("renders schema columns, numeric bars, private locks and sorts with empty values last", async () => {
  setup("/c/shelves");
  const table = await screen.findByRole("table", { name: "Shelves" });
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent),
  ).toEqual(["caption", "score", "when", "phase"]);
  expect(within(table).getAllByRole("meter")).toHaveLength(3);
  expect(within(table).getByRole("meter", { name: "score: 12" }).className).toContain("w-full");
  expect(within(table).getByRole("meter", { name: "score: 3" }).className).toContain("w-1/4");
  expect(table.querySelector("[style]")).toBeNull();
  expect(within(table).getByLabelText("Private item")).toBeTruthy();

  const order = () =>
    within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getByRole("link").textContent);

  fireEvent.click(within(table).getByRole("button", { name: "score" }));
  await waitFor(() => expect(order()).toEqual(["Alpha", "Delta", "Beta", "Gamma"]));
  expect(within(table).getAllByRole("columnheader")[1]?.getAttribute("aria-sort")).toBe(
    "ascending",
  );
  fireEvent.click(within(table).getByRole("button", { name: "score" }));
  await waitFor(() => expect(order()).toEqual(["Beta", "Delta", "Alpha", "Gamma"]));
  fireEvent.click(within(table).getByRole("button", { name: "when" }));
  await waitFor(() => expect(order()).toEqual(["Delta", "Beta", "Alpha", "Gamma"]));
  fireEvent.click(within(table).getByRole("button", { name: "when" }));
  await waitFor(() => expect(order()).toEqual(["Alpha", "Beta", "Delta", "Gamma"]));
});

it("searches field values and filters any field, preserving filters in the URL", async () => {
  const { router } = setup("/c/shelves");
  const table = await screen.findByRole("table");
  fireEvent.change(screen.getByRole("textbox", { name: "Search collection" }), {
    target: { value: "odd" },
  });
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  expect(within(table).getByRole("link").textContent).toBe("Gamma");
  fireEvent.change(screen.getByRole("textbox", { name: "Search collection" }), {
    target: { value: "" },
  });
  expect(
    screen.getByRole("button", { name: "Filter and sort" }).getAttribute("aria-expanded"),
  ).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Filter and sort" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Filter field" }), {
    target: { value: "score" },
  });
  fireEvent.change(await screen.findByRole("textbox", { name: "Filter value" }), {
    target: { value: "12" },
  });
  await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(2));
  expect(within(table).getByRole("link").textContent).toBe("Beta");
  expect(router.state.location.search).toMatchObject({ filter: "score", value: "12" });
  fireEvent.click(screen.getByRole("button", { name: "Filter and sort" }));
  expect(screen.queryByRole("textbox", { name: "Filter value" })).toBeNull();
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
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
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
