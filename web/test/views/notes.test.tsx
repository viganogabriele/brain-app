import { ItemDetailSchema } from "@brain/shared";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { mediaAt, TestResizeObserver } from "../fixtures.ts";
import { FakeEventSource, fetchFixture, item, requestPath, setup } from "./fixtures.tsx";

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(390));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("selects a full-row note, renders its Markdown and searches without a server request", async () => {
  const note = ItemDetailSchema.parse({
    ...item("Loose", {}, { collection: null, path: "loose.md" }),
    body: "## Readable\n\n**Strong text** and a paragraph.",
    source: "## Readable\n\n**Strong text** and a paragraph.",
    frontmatterError: null,
    links: [],
    linked: [],
    history: [],
    problems: [],
  });

  const fetcher = vi.fn<typeof fetch>(async (input) =>
    requestPath(input) === "/api/items/loose.md" ? Response.json(note) : fetchFixture(input),
  );

  const { router } = setup("/notes", fetcher);
  fireEvent.click(await screen.findByRole("button", { name: "Open note: Loose" }));
  const reader = await screen.findByRole("region", { name: "Note reader" });
  expect(await within(reader).findByRole("heading", { name: "Readable" })).toBeTruthy();
  expect(within(reader).getByText("Strong text").tagName).toBe("STRONG");
  expect(within(reader).getByRole("button", { name: "Edit source" })).toBeTruthy();
  expect(router.state.location.pathname).toBe("/notes");
  expect(screen.queryByRole("table")).toBeNull();
  const count = fetcher.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "All notes" }));
  fireEvent.change(screen.getByRole("searchbox", { name: "Search notes" }), {
    target: { value: "unmatched" },
  });
  expect(screen.getByText("No matching notes.")).toBeTruthy();
  expect(fetcher.mock.calls).toHaveLength(count);
});
