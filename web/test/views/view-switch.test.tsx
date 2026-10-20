import { CollectionSchema } from "@brain/shared";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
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
