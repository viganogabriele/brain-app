import { cleanup, fireEvent, screen } from "@testing-library/react";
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

it("opens notes through a single full-row link and searches locally", async () => {
  const fetcher = vi.fn<typeof fetch>(async (input) => fetchFixture(input));
  setup("/notes", fetcher);
  const note = await screen.findByRole("link", { name: "Loose" });
  expect(note.getAttribute("href")).toBe("/items/loose.md");
  expect(note.textContent).toContain("loose.md");
  expect(screen.queryByRole("table")).toBeNull();
  const count = fetcher.mock.calls.length;
  fireEvent.change(screen.getByRole("searchbox", { name: "Search notes" }), {
    target: { value: "unmatched" },
  });
  expect(screen.getByText("No matching notes.")).toBeTruthy();
  expect(fetcher.mock.calls).toHaveLength(count);
});
