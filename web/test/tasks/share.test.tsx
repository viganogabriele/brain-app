import { AppTaskSchema, type AppTask, type TaskShare } from "@brain/shared";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { mediaAt, TestResizeObserver } from "../fixtures.ts";
import { FakeEventSource, fetchFixture, items, setup } from "../views/fixtures.tsx";

const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});

beforeEach(() => {
  writeText.mockClear();
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("ClipboardItem", undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const task = AppTaskSchema.parse({
  id: "task-1",
  title: "Paint the fence",
  notes: "Use the green tin",
  due: null,
  priority: "normal",
  listId: null,
  done: false,
  version: 1,
  createdAt: "2026-10-19T12:00:00Z",
  updatedAt: "2026-10-19T12:00:00Z",
  sourcePath: null,
});

const shared: TaskShare = {
  person: "Marta",
  started: false,
  note: "",
  answeredAt: null,
  withNotes: false,
  expiresAt: "2099-01-01T00:00:00.000Z",
};

function mount(path: string, start: AppTask) {
  let current = start;
  const sent: { url: string; body: unknown }[] = [];

  setup(path, async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();

    if (init?.method === "POST") {
      const body: unknown = JSON.parse(z.string().parse(init.body));
      sent.push({ url, body });

      if (url === "/api/tasks/task-1/share") {
        const { person = "" } = z.object({ person: z.string().optional() }).parse(body);
        current = { ...current, share: { ...shared, person } };

        return Response.json({ task: current, key: "secret-key", replaced: false });
      }

      if (url === "/api/tasks/task-1/unshare") {
        current = { ...current, share: null };

        return Response.json(current);
      }

      return Response.json({ ...current, id: "task-2", title: "Buy brushes" }, { status: 201 });
    }

    if (url === "/api/tasks") return Response.json([current]);

    const page = items.find((entry) => url === `/api/items/${entry.path}`);

    if (page)
      return Response.json({
        ...page,
        body: "",
        source: null,
        links: [],
        linked: [],
        history: [],
        problems: [],
        frontmatterError: null,
      });

    return fetchFixture(input);
  });

  return sent;
}

describe("sharing a task", () => {
  it("shares an existing task in place, without its notes unless asked", async () => {
    const sent = mount("/tasks", task);
    fireEvent.click(await screen.findByRole("button", { name: "Share: Paint the fence" }));
    const dialog = await screen.findByRole("dialog", { name: "Share this task" });

    expect(
      within(dialog).getByRole("switch", { name: "Include my notes" }).getAttribute("aria-checked"),
    ).toBe("false");
    fireEvent.change(within(dialog).getByLabelText(/Who is it for/), {
      target: { value: "Marta" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy link" }));

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/share#secret-key`),
    );
    expect(sent).toEqual([
      { url: "/api/tasks/task-1/share", body: { person: "Marta", withNotes: false } },
    ]);
    expect(await within(dialog).findByText("Waiting for Marta")).toBeTruthy();
  });

  it("shows who has a task and what they wrote, and can stop sharing", async () => {
    const sent = mount("/tasks", {
      ...task,
      share: { ...shared, started: true, note: "Half done", answeredAt: "2026-10-20T08:00:00Z" },
    });

    expect(await screen.findByText("Half done")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Shared. In progress with Marta: Paint the fence",
      }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Share this task" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Stop sharing" }));
    await waitFor(() => expect(within(dialog).queryByText("In progress with Marta")).toBeNull());
    expect(sent.map((entry) => entry.url)).toEqual(["/api/tasks/task-1/unshare"]);
  });
});

it("adds a task from a page, already linked to it", async () => {
  const page = items[0];

  if (!page) throw new Error("Missing fixture item");
  const sent = mount(`/items/${page.path}`, { ...task, attachments: [page.path] });
  const section = await screen.findByRole("region", { name: "Tasks" });

  expect(await within(section).findByText("Paint the fence")).toBeTruthy();
  const field = within(section).getByRole("textbox", { name: `Add a task for ${page.title}` });
  fireEvent.change(field, { target: { value: "Buy brushes" } });
  fireEvent.submit(field.closest("form") ?? field);
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({
    url: "/api/tasks",
    body: { title: "Buy brushes", attachments: [page.path] },
  });
});
