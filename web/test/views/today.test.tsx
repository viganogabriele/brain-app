import { AppTaskSchema, TodaySchema } from "@brain/shared";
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

it("separates app tasks from upcoming events, opens message drafts and exposes recent undo", async () => {
  const first = items[0];

  if (!first) throw new Error("Missing fixture item");

  const data = TodaySchema.parse({
    ...today,
    agenda: [
      { item: first, field: "when", day: "2026-10-21", overdue: false, done: false },
      {
        item: { ...first, collection: "legacy-tasks", title: "Legacy task date" },
        field: "when",
        day: "2026-10-20",
        overdue: false,
        done: false,
      },
    ],
    stale: [{ item: first, field: "when", date: "2026-06-20", ageDays: 122 }],
    recent: [
      {
        hash: "abc",
        shortHash: "abc",
        date: "2026-10-19T09:00:00Z",
        origin: "app",
        subject: "Adjust a caption",
        files: [first.path],
        undoable: true,
      },
    ],
  });

  const task = AppTaskSchema.parse({
    id: "task-1",
    title: "Internal follow-up",
    notes: "",
    due: "2026-10-19",
    priority: "high",
    done: false,
    version: 1,
    sourcePath: null,
    createdAt: "2026-10-19T12:00:00Z",
    updatedAt: "2026-10-19T12:00:00Z",
  });

  const fetcher = vi.fn<typeof fetch>(async (input) => {
    if (input === "/api/today") return Response.json(data);

    if (input === "/api/tasks") return Response.json([task]);

    if (input === "/api/meta")
      return Response.json({
        ...metaFixture,
        collections: [collection, { ...collection, name: "legacy-tasks", doneField: "checked" }],
      });

    return fetchFixture(input);
  });

  setup("/today", fetcher);
  expect(await screen.findByText("Tuesday, 20 October 2026")).toBeTruthy();
  const focus = await screen.findByRole("region", { name: "Your focus" });
  expect(
    await within(focus).findByRole("checkbox", { name: "Complete: Internal follow-up" }),
  ).toBeTruthy();
  expect(within(focus).getByText("High priority")).toBeTruthy();
  expect(screen.getByRole("textbox", { name: "Quick add" }).hasAttribute("disabled")).toBe(false);
  const events = screen.getByRole("region", { name: "Upcoming events" });
  expect(within(events).getByRole("heading", { name: "Tomorrow" })).toBeTruthy();
  expect(within(events).getByRole("link", { name: /Alpha/ })).toBeTruthy();
  expect(screen.queryByText("Legacy task date")).toBeNull();
  const stale = screen.getByRole("region", { name: "Getting stale" });
  expect(within(stale).getByText("When 4 months ago")).toBeTruthy();
  fireEvent.click(within(stale).getByRole("button", { name: "Ask about Alpha" }));
  expect(screen.getByRole("textbox", { name: "Draft" }).textContent).toBe(
    "[[alpha]] is getting stale (When: 2026-06-20). What should I do next?",
  );
  expect(screen.getByRole("list", { name: "Attachments" }).textContent).toBe(first.path);
  const activity = screen.getByRole("region", { name: "Workspace activity" });
  expect(within(activity).getByText("Adjust a caption")).toBeTruthy();
  expect(within(activity).getByRole("link", { name: "2 to review" }).getAttribute("href")).toBe(
    "/problems",
  );
  expect(
    within(activity)
      .getByRole("button", { name: "Undo Adjust a caption" })
      .hasAttribute("disabled"),
  ).toBe(false);
  expect(fetcher.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
});

it("always offers task creation and keeps the full-month calendar behind a custom disclosure", async () => {
  const fetcher = vi.fn<typeof fetch>(async (input) => fetchFixture(input));
  setup("/today", fetcher);
  await screen.findByRole("region", { name: "Your focus" });
  expect(screen.getByRole("textbox", { name: "Quick add" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "New task" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "October 2026" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Calendar" }));
  expect(await screen.findByRole("heading", { name: "October 2026" })).toBeTruthy();
  expect(
    fetcher.mock.calls.some(([input]) =>
      requestPath(input).includes("from=2026-10-01&to=2026-10-31"),
    ),
  ).toBe(true);
});
