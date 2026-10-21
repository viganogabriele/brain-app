import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { mediaAt, TestResizeObserver } from "../fixtures.ts";
import { FakeEventSource, fetchFixture, setup } from "./fixtures.tsx";

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(390));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("lists uncollected items with paths and link counts and searches locally", async () => {
  const fetcher = vi.fn<typeof fetch>(async (input) => fetchFixture(input));
  setup("/notes", fetcher);
  const table = await screen.findByRole("table");
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent),
  ).toEqual(["Title", "Path", "Links"]);
  expect(within(table).getByRole("link", { name: "Loose" }).getAttribute("href")).toBe(
    "/items/loose.md",
  );
  expect(within(table).getByText("loose.md").className).toContain("font-mono");
  expect(within(table).getByText("2")).toBeTruthy();
  const count = fetcher.mock.calls.length;
  fireEvent.change(screen.getByRole("textbox", { name: "Search notes" }), {
    target: { value: "unmatched" },
  });
  expect(screen.getByText("No matching notes.")).toBeTruthy();
  expect(fetcher.mock.calls).toHaveLength(count);
});
