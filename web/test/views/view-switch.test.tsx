import { CollectionSchema } from "@brain/shared";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { chooseOption } from "../choose-option.ts";
import { CollectionOverview } from "../../src/components/collection/collection-overview.tsx";
import { supportedViews } from "../../src/components/collection/model.ts";
import { mediaAt, TestResizeObserver } from "../fixtures.ts";
import { collection, FakeEventSource, field, item, items, mount, setup } from "./fixtures.tsx";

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
  expect(screen.getByRole("combobox", { name: "Filter value" }).textContent).toContain("First");
});

it("keeps phone filters inline with the same search, sorting and grouping controls", async () => {
  vi.stubGlobal("matchMedia", mediaAt(390));
  const { router } = setup("/c/shelves?view=board&field=phase");
  const toolbar = await screen.findByRole("toolbar", { name: "Collection controls" });
  expect(within(within(toolbar).getByLabelText("Views")).getAllByRole("button")).toHaveLength(4);
  const trigger = within(toolbar).getByRole("button", { name: "Filter and sort" });
  fireEvent.click(trigger);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("combobox", { name: "Group by" })).toBeTruthy();
  fireEvent.change(within(toolbar).getByRole("searchbox", { name: "Search collection" }), {
    target: { value: "Alpha" },
  });
  await chooseOption("Filter field", "Phase");
  await chooseOption("Filter value", "First");
  await chooseOption("Sort", "Score, descending");
  await waitFor(() =>
    expect(router.state.location.search).toMatchObject({
      filter: "phase",
      value: "First",
      sort: "-score",
    }),
  );
  fireEvent.click(trigger);
  expect(screen.queryByRole("combobox", { name: "Sort" })).toBeNull();
  expect(
    within(toolbar).getByRole("searchbox", { name: "Search collection" }).getAttribute("value"),
  ).toBe("Alpha");
  fireEvent.click(within(toolbar).getByRole("button", { name: "Calendar" }));
  fireEvent.click(trigger);
  expect(await screen.findByRole("combobox", { name: "Date field" })).toBeTruthy();
});

it("offers the same views whatever a collection's icon or title field", () => {
  const renamed = CollectionSchema.parse({ ...collection, titleField: "name", icon: "users" });
  expect(supportedViews(renamed, items)).toEqual(supportedViews(collection, items));
});

it("keeps the calendar date editable when a timeline card hides its repeated summary", async () => {
  const calendarCollection = CollectionSchema.parse({
    ...collection,
    views: [{ type: "calendar", field: "when" }],
    summary: ["when", "phase"],
  });

  mount(
    <CollectionOverview
      collection={calendarCollection}
      items={[item("Alpha", { when: "2026-10-19", phase: "First" })]}
      today="2026-10-20"
    />,
  );
  const card = await screen.findByRole("article");
  expect(within(card).queryByText("When")).toBeNull();
  fireEvent.click(within(card).getByRole("button", { name: "Edit details: Alpha" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit details" });
  expect(within(dialog).getByRole("button", { name: "when" })).toBeTruthy();
});
