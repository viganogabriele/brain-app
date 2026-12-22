import { CollectionSchema } from "@brain/shared";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { chooseFacet, chooseOption } from "../choose-option.ts";
import { CollectionOverview } from "../../src/components/collection/collection-overview.tsx";
import { supportedViews } from "../../src/components/collection/model.ts";
import { mediaAt, TestResizeObserver } from "../fixtures.ts";
import {
  collection,
  FakeEventSource,
  fetchFixture,
  field,
  item,
  items,
  mount,
  setup,
} from "./fixtures.tsx";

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
  expect(screen.getByRole("button", { name: "Phase: First" })).toBeTruthy();
});

it("offers search, filters and order on a phone without opening a panel", async () => {
  vi.stubGlobal("matchMedia", mediaAt(390));
  const { router } = setup("/c/shelves?view=board&field=phase");
  const toolbar = await screen.findByRole("toolbar", { name: "Collection controls" });
  expect(within(within(toolbar).getByLabelText("Views")).getAllByRole("button")).toHaveLength(4);
  fireEvent.change(within(toolbar).getByRole("searchbox", { name: "Search collection" }), {
    target: { value: "Alpha" },
  });
  await chooseFacet("Filter by phase", /^First/);
  await chooseOption("Sort", "Score: highest first");
  await waitFor(() =>
    expect(router.state.location.search).toMatchObject({
      filter: "phase",
      value: "First",
      sort: "-score",
    }),
  );
  expect(
    within(toolbar).getByRole("searchbox", { name: "Search collection" }).getAttribute("value"),
  ).toBe("Alpha");
  fireEvent.click(within(toolbar).getByRole("button", { name: "Calendar" }));
  // A calendar has its own order.
  await waitFor(() => expect(screen.queryByRole("combobox", { name: "Sort" })).toBeNull());
});

it("offers the same views whatever a collection's icon or title field", () => {
  const renamed = CollectionSchema.parse({ ...collection, titleField: "name", icon: "users" });
  expect(supportedViews(renamed, items)).toEqual(supportedViews(collection, items));
});

it("keeps a saved view's items across layouts until All is chosen", async () => {
  const savedCalendar = CollectionSchema.parse({
    ...collection,
    fields: collection.fields.map((entry) => ({ ...entry, agenda: false })),
    views: [
      {
        type: "calendar",
        field: "when",
        label: "First phase",
        filter: [{ field: "phase", op: "is", values: ["First"] }],
      },
    ],
  });

  const { router } = setup("/c/shelves?view=calendar&saved=First%20phase", async (input) => {
    if (input === "/api/collections/shelves/items")
      return Response.json([
        ...items,
        item("Second appointment", { when: "2026-10-22", phase: "Second" }),
      ]);

    const response = fetchFixture(input);

    if (input !== "/api/meta") return response;

    return Response.json({ ...(await response.json()), collections: [savedCalendar] });
  });

  const saved = await screen.findByRole("button", { name: "First phase1" });
  await screen.findByText("Alpha");
  expect(saved.getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("Second appointment")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Table" }));
  await screen.findByRole("table");
  expect(saved.getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("Second appointment")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^All/ }));

  await screen.findAllByText("Second appointment");
  expect(saved.getAttribute("aria-pressed")).toBe("false");
  expect(router.state.location.search.saved).toBeUndefined();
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

it("shows the nearest dates first even when more are planned than one page holds", async () => {
  const planned = Array.from({ length: 40 }, (_, index) =>
    item(`Plan ${index}`, {
      when: `2027-${String(12 - Math.floor(index / 4)).padStart(2, "0")}-01`,
    }),
  );

  const events = CollectionSchema.parse({
    ...collection,
    views: [{ type: "calendar", field: "when" }],
  });

  const near = item("Tomorrow", { when: "2026-10-21" });
  mount(<CollectionOverview collection={events} items={[...planned, near]} today="2026-10-20" />);
  const titles = await screen.findAllByRole("link", { name: /Tomorrow|Plan/ });
  expect(titles[0]?.textContent).toBe("Tomorrow");
});
