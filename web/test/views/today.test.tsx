import { TodaySchema } from "@brain/shared";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { mediaAt, metaFixture, TestResizeObserver } from "../fixtures.ts";
import {
  collection,
  FakeEventSource,
  fetchFixture,
  items,
  requestPath,
  setup,
  today,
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

it("groups overdue days first, prefills Ask, and enables task, quick add, and undo controls", async () => {
  const first = items[0];
  const second = items[1];

  if (!first || !second) throw new Error("Missing fixture items");

  const data = TodaySchema.parse({
    ...today,
    quickAddCollection: collection.name,
    agenda: [
      { item: first, field: "when", day: "2026-10-21", overdue: false, done: false },
      { item: second, field: "when", day: "2026-10-19", overdue: true, done: false },
      { item: first, field: "when", day: "2026-10-20", overdue: false, done: false },
    ],
    stale: [{ item: first, field: "when", date: "2026-06-20", ageDays: 122 }],
    recent: [
      {
        hash: "abc",
        shortHash: "abc",
        date: "2026-10-19T09:00:00Z",
        origin: "app",
        subject: "Adjust a caption",
        files: [first.path, "notes/one.md", "notes/two.md", "notes/three.md", "notes/four.md"],
        undoable: true,
      },
    ],
  });

  const fetcher = vi.fn<typeof fetch>(async (input) => {
    if (input === "/api/today") return Response.json(data);

    if (input === "/api/meta")
      return Response.json({
        ...metaFixture,
        collections: [{ ...collection, doneField: "checked" }],
      });

    return fetchFixture(input);
  });

  setup("/", fetcher);
  expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();
  expect(await screen.findByText("Tuesday, October 20, 2026")).toBeTruthy();
  const agenda = await screen.findByRole("region", { name: "Due and upcoming" });
  expect(
    within(agenda)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent),
  ).toEqual(["Overdue · Mon 19 Oct", "Today", "Tomorrow"]);
  expect(
    within(agenda)
      .getAllByRole("checkbox")
      .every((checkbox) => !checkbox.hasAttribute("disabled")),
  ).toBe(true);
  expect(screen.getByRole("textbox", { name: "Quick add" }).hasAttribute("disabled")).toBe(false);
  expect(screen.getByRole("link", { name: "2 problems" }).getAttribute("href")).toBe("/problems");
  const stale = screen.getByRole("region", { name: "Getting stale" });
  expect(within(stale).getByText("4 months ago")).toBeTruthy();
  fireEvent.click(within(stale).getByRole("button", { name: "Ask" }));
  expect(screen.getByRole("textbox", { name: "Draft" }).textContent).toBe(
    "Draft a message to [[alpha]]",
  );
  expect(screen.getByRole("list", { name: "Attachments" }).textContent).toBe(first.path);
  const changes = screen.getByRole("region", { name: "Recent changes" });
  fireEvent.click(within(changes).getByText("Recent changes"));
  expect(within(changes).getByText("app")).toBeTruthy();
  expect(within(changes).getByText("Adjust a caption")).toBeTruthy();
  const filesDisclosure = within(changes).getByText("5 files");
  expect(filesDisclosure.closest("details")?.open).toBe(false);
  fireEvent.click(filesDisclosure);
  expect(filesDisclosure.closest("details")?.open).toBe(true);
  expect(within(changes).getByText(first.path).closest("details")?.className).toContain(
    "font-mono",
  );
  expect(
    within(changes).getByRole("button", { name: "Undo Adjust a caption" }).hasAttribute("disabled"),
  ).toBe(false);
  expect(fetcher.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
});

it("omits quick add without a configured collection and requests the full month", async () => {
  const fetcher = vi.fn<typeof fetch>(async (input) => fetchFixture(input));
  setup("/", fetcher);
  await screen.findByRole("region", { name: "Due and upcoming" });
  expect(screen.queryByRole("textbox", { name: "Quick add" })).toBeNull();
  fireEvent.click(screen.getByText("Calendar", { selector: "summary" }));
  expect(await screen.findByRole("heading", { name: "October 2026" })).toBeTruthy();
  expect(
    fetcher.mock.calls.some(([input]) =>
      requestPath(input).includes("from=2026-10-01&to=2026-10-31"),
    ),
  ).toBe(true);
});
