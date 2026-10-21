import { CollectionSchema } from "@brain/shared";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { supportedViews } from "../../src/components/collection/model.ts";
import { mediaAt, TestResizeObserver } from "../fixtures.ts";
import { collection, FakeEventSource, field, item, items, setup } from "./fixtures.tsx";

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("offers declared views, enum and small text boards, and agenda calendars", () => {
  expect(supportedViews(collection, items).map((view) => view.type)).toContain("board");
  expect(supportedViews(collection, items).map((view) => view.type)).toContain("calendar");
  const text = CollectionSchema.parse({ ...collection, fields: [field("category", "text")] });
  expect(
    supportedViews(text, [item("A", { category: "One" }), item("B", { category: "Two" })]).map(
      (view) => view.type,
    ),
  ).toEqual(["table", "board"]);

  const many = Array.from({ length: 9 }, (_, index) =>
    item(`Entry${index}`, { category: `Value${index}` }),
  );

  expect(supportedViews(text, many).map((view) => view.type)).toEqual(["table"]);

  const declared = CollectionSchema.parse({
    ...text,
    views: [{ type: "board", groupBy: "category" }],
  });

  expect(supportedViews(declared, many).map((view) => view.type)).toEqual(["board", "table"]);
});

it("round-trips view, grouping, sort and filter through URL search", async () => {
  const { router } = setup(
    "/c/shelves?view=board&field=phase&sort=-score&filter=phase&value=First",
  );

  await screen.findByRole("region", { name: "First" });
  expect(screen.getByRole("button", { name: "Board", pressed: true })).toBeTruthy();
  expect(router.state.location.search).toMatchObject({
    view: "board",
    field: "phase",
    sort: "-score",
    filter: "phase",
    value: "First",
  });
  fireEvent.click(screen.getByRole("button", { name: "Table" }));
  await screen.findByRole("table");
  await waitFor(() =>
    expect(router.state.location.search).toMatchObject({
      view: "table",
      sort: "-score",
      filter: "phase",
      value: "First",
    }),
  );
  const url = router.state.location.href;
  cleanup();
  setup(url);
  await screen.findByRole("table");
  expect(screen.getByRole("combobox", { name: "Sort" }).getAttribute("aria-label")).toBe("Sort");
  expect(screen.getByRole("textbox", { name: "Filter value" }).getAttribute("value")).toBe("First");
});

it("keeps phone controls in one row and opens search, filtering, sorting and grouping in a bottom sheet", async () => {
  vi.stubGlobal("matchMedia", mediaAt(390));
  const { router } = setup("/c/shelves?view=board&field=phase");
  const toolbar = await screen.findByRole("toolbar", { name: "Collection controls" });
  expect(
    toolbar
      .querySelector('[data-ui="collection-primary-controls"]')
      ?.classList.contains("flex-wrap"),
  ).toBe(true);
  const views = within(toolbar).getByLabelText("Views");
  expect(views.classList.contains("border")).toBe(true);
  expect(within(views).getAllByRole("button")).toHaveLength(3);
  const add = within(toolbar).getByRole("button", { name: "New item" });
  expect(add.querySelector(".md\\:inline")?.classList.contains("hidden")).toBe(true);
  const trigger = within(toolbar).getByRole("button", { name: "Filter" });
  expect(trigger.classList.contains("md:hidden")).toBe(true);
  fireEvent.click(trigger);
  const sheet = await screen.findByRole("dialog", { name: "Collection controls" });
  expect(sheet.classList.contains("bottom-0")).toBe(true);
  expect(within(sheet).getByRole("combobox", { name: "Group by" })).toBeTruthy();
  expect(within(sheet).getByRole("combobox", { name: "Sort" })).toBeTruthy();
  fireEvent.change(within(sheet).getByRole("textbox", { name: "Search collection" }), {
    target: { value: "Alpha" },
  });
  fireEvent.change(within(sheet).getByRole("combobox", { name: "Filter field" }), {
    target: { value: "phase" },
  });
  fireEvent.change(await within(sheet).findByRole("textbox", { name: "Filter value" }), {
    target: { value: "First" },
  });
  await waitFor(() =>
    expect(router.state.location.search).toMatchObject({ filter: "phase", value: "First" }),
  );
  fireEvent.change(within(sheet).getByRole("combobox", { name: "Sort" }), {
    target: { value: "-score" },
  });
  await waitFor(() =>
    expect(router.state.location.search).toMatchObject({
      filter: "phase",
      value: "First",
      sort: "-score",
    }),
  );
  fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(
    within(toolbar).getByRole("textbox", { name: "Search collection" }).getAttribute("value"),
  ).toBe("Alpha");
  fireEvent.click(within(toolbar).getByRole("button", { name: "Calendar" }));
  fireEvent.click(trigger);
  expect(
    within(await screen.findByRole("dialog")).getByRole("combobox", { name: "Date field" }),
  ).toBeTruthy();
});
