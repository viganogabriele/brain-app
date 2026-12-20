import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { mediaAt, TestResizeObserver } from "../fixtures.ts";
import { FakeEventSource, fetchFixture, items, setup } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("opens the attached guide from a task and downloads the unchanged Markdown", async () => {
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);
  const path = "documents/pc/uptime-kuma.md";
  const source = "---\ntitle: Guide\n---\n\n**Configure the monitor**";
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");

  setup("/tasks", async (input) => {
    if (input === "/api/tasks")
      return Response.json([
        {
          id: "1",
          title: "Configure Uptime Kuma",
          attachments: [path],
          done: false,
          version: 1,
          createdAt: "2026-10-19",
          updatedAt: "2026-10-19",
          sourcePath: null,
        },
      ]);

    if (input === "/api/items/" + path)
      return Response.json({
        ...items[0],
        path,
        title: "Guide",
        body: "**Configure the monitor**",
        source,
        links: [],
        linked: [],
        history: [],
        problems: [],
        frontmatterError: null,
      });

    return fetchFixture(input);
  });

  fireEvent.click(await screen.findByText("uptime-kuma.md"));
  expect(await screen.findByText("Configure the monitor")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(await screen.findByRole("button", { name: "Download uptime-kuma.md" }));
  await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
  const blob = createUrl.mock.calls[0]?.[0];

  expect(blob).toBeInstanceOf(Blob);

  if (blob instanceof Blob) expect(await blob.text()).toBe(source);
});
