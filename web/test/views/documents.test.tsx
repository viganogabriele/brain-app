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

it("filters documents by category without treating root files as categories", async () => {
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);

  setup("/documents", async (input) => {
    if (input === "/api/link-targets")
      return Response.json([
        {
          id: "documents/pc/uptime-kuma.md",
          slug: "uptime-kuma",
          title: "Uptime Kuma",
          collection: null,
          linkCount: 0,
          tags: [],
          modified: 200,
        },
        {
          id: "documents/readme.md",
          slug: "readme",
          title: "Root readme",
          collection: null,
          linkCount: 0,
          tags: [],
          modified: 100,
        },
      ]);

    if (input === "/api/tasks")
      return Response.json([
        {
          id: "1",
          title: "Install monitor",
          attachments: ["documents/pc/uptime-kuma.md"],
          done: false,
          version: 1,
          createdAt: "2026-10-19",
          updatedAt: "2026-10-19",
          sourcePath: null,
        },
      ]);

    return fetchFixture(input);
  });

  expect(await screen.findByText("Uptime Kuma")).toBeTruthy();
  expect(screen.getByText("Root readme")).toBeTruthy();
  expect(screen.getByText("Tasks · Install monitor")).toBeTruthy();

  const select = screen.getByRole("combobox", { name: "Category" });
  const options = Array.from(select.querySelectorAll("option")).map((o) => o.textContent);
  expect(options).toEqual(["All categories", "pc"]);

  fireEvent.change(select, { target: { value: "pc" } });
  expect(screen.getByText("Uptime Kuma")).toBeTruthy();
  expect(screen.queryByText("Root readme")).toBeNull();
});
