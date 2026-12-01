import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { useState, type ReactNode } from "react";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";

import { PropertyField } from "../../src/components/edit/property-field.tsx";
import { ValueEditor } from "../../src/components/edit/value-editors.tsx";
import { SourceEditor } from "../../src/components/edit/source-editor.tsx";
import { NewItemDialog } from "../../src/components/edit/new-item-dialog.tsx";
import { TaskCheckbox } from "../../src/components/edit/task-checkbox.tsx";
import { UndoButton } from "../../src/components/edit/undo-button.tsx";
import { CollectionBoard } from "../../src/components/collection/collection-board.tsx";
import { QuickAdd } from "../../src/components/today/today-view.tsx";
import { Toaster } from "../../src/components/ui/sonner.tsx";
import { ChatDockProvider } from "../../src/lib/chat-dock.tsx";
import { PrivateModeProvider } from "../../src/lib/private-mode.tsx";
import { ApiProvider, useToday } from "../../src/lib/queries.ts";
import { CollectionSchema, type FieldDef } from "@brain/shared";
import { collection, items, requestPath, today } from "../views/fixtures.tsx";
import { z } from "zod";
import { chooseOption } from "../choose-option.ts";

const textField: FieldDef = {
  name: "caption",
  type: "text",
  values: null,
  required: false,
  staleAfterDays: null,
  agenda: false,
  declared: true,
};

function PropertyHarness() {
  const [item, setItem] = useState({
    path: "shelves/seed.md",
    hash: "initial-hash",
    readonly: false,
    value: "Original",
  });

  return (
    <>
      <PropertyField
        item={item}
        name="caption"
        def={textField}
        value={item.value}
        today="2026-10-20"
        resolve={() => null}
      />
      <button
        type="button"
        onClick={() => setItem({ ...item, hash: "external-hash", value: "External update" })}
      >
        Simulate external update
      </button>
    </>
  );
}

function SourceHarness() {
  const [item, setItem] = useState({
    path: "shelves/seed.md",
    hash: "initial-hash",
    source: "---\ntitle: Seed\n---\nOriginal body",
    readonly: false,
  });

  return (
    <>
      <SourceEditor item={item} />
      <button
        type="button"
        onClick={() =>
          setItem({
            ...item,
            hash: "external-hash",
            source: "---\ntitle: Seed\n---\nExternal body",
          })
        }
      >
        Simulate external update
      </button>
    </>
  );
}

function RefetchHarness() {
  const query = useToday();

  return (
    <>
      <PropertyHarness />
      <output aria-label="Index date">{query.data?.today}</output>
    </>
  );
}

function setup(content: ReactNode, fetcher: typeof fetch) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <ApiProvider fetch={fetcher}>
        <PrivateModeProvider>
          <ChatDockProvider>
            {content}
            <Toaster />
          </ChatDockProvider>
        </PrivateModeProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

function requestBody(fetcher: ReturnType<typeof vi.fn<typeof fetch>>) {
  const request = fetcher.mock.calls.find(([input]) => requestPath(input).startsWith("/api/ops/"));
  const body = request?.[1]?.body;
  const encoded = z.string().parse(body);

  return z.record(z.string(), z.unknown()).parse(JSON.parse(encoded));
}

function operationPath(fetcher: ReturnType<typeof vi.fn<typeof fetch>>) {
  return fetcher.mock.calls
    .map(([input]) => requestPath(input))
    .find((path) => path.startsWith("/api/ops/"));
}

function definition(
  name: string,
  type: FieldDef["type"],
  values: string[] | null = null,
): FieldDef {
  return { ...textField, name, type, values };
}

beforeEach(() => {
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => new DOMRect(0, 0, 0, 0),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("saves an inline draft with its original base hash after an external update", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ commit: "commit01", path: null, hash: null }),
  );

  setup(<PropertyHarness />, fetcher);

  expect(screen.queryByRole("textbox", { name: "caption" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Edit caption" }));
  const input = await screen.findByRole("textbox", { name: "caption" });
  expect(document.activeElement).toBe(input);
  await userEvent.type(input, " edited");
  fireEvent.click(screen.getByText("Simulate external update"));

  if (!(input instanceof HTMLInputElement)) throw new Error("Expected a text input");
  expect(input.value).toBe("Original edited");
  fireEvent.blur(input);

  await waitFor(() => expect(fetcher).toHaveBeenCalled());
  expect(fetcher.mock.calls[0]?.[0]).toBe("/api/ops/set-field");
  expect(requestBody(fetcher)).toEqual({
    path: "shelves/seed.md",
    key: "caption",
    value: "Original edited",
    baseHash: "initial-hash",
  });
});

it("keeps the open source draft and original base hash across an external update", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ commit: "commit01", path: null, hash: null }),
  );

  setup(<SourceHarness />, fetcher);
  const user = userEvent.setup();

  await user.click(await screen.findByRole("button", { name: "Edit source" }));
  await waitFor(() => expect(document.querySelector(".cm-content")).toBeTruthy());
  const editor = document.querySelector(".cm-content");

  if (!(editor instanceof HTMLElement)) throw new Error("CodeMirror editor did not mount");
  await user.click(editor);
  await user.keyboard("{Control>}{End}{/Control}");
  await user.type(editor, "\nDraft line");
  fireEvent.click(screen.getByText("Simulate external update"));
  expect(document.querySelector(".cm-content")?.textContent).toContain("Draft line");
  expect(document.querySelector(".cm-content")?.textContent).not.toContain("External body");
  await user.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => expect(fetcher).toHaveBeenCalled());
  expect(fetcher.mock.calls[0]?.[0]).toBe("/api/ops/write-source");
  expect(requestBody(fetcher)).toEqual({
    path: "shelves/seed.md",
    content: "\nDraft line---\ntitle: Seed\n---\nOriginal body",
    baseHash: "initial-hash",
  });
});

it("saves text on Enter and cancels an uncommitted draft with Escape", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ commit: "commit01", path: null, hash: null }),
  );

  setup(<PropertyHarness />, fetcher);
  fireEvent.click(await screen.findByRole("button", { name: "Edit caption" }));
  const input = await screen.findByRole("textbox", { name: "caption" });
  await userEvent.type(input, " edited");
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(fetcher).toHaveBeenCalled());
  expect(requestBody(fetcher)).toMatchObject({
    value: "Original edited",
  });

  cleanup();

  const noWrite = vi.fn<typeof fetch>(async () =>
    Response.json({ commit: "commit01", path: null, hash: null }),
  );

  setup(<PropertyHarness />, noWrite);
  fireEvent.click(await screen.findByRole("button", { name: "Edit caption" }));
  const cancelInput = await screen.findByRole("textbox", { name: "caption" });
  await userEvent.type(cancelInput, " discarded");
  await userEvent.keyboard("{Escape}");
  fireEvent.blur(cancelInput);

  if (!(cancelInput instanceof HTMLInputElement)) throw new Error("Expected a text input");
  expect(screen.queryByRole("textbox", { name: "caption" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit caption" }));
  expect(noWrite).not.toHaveBeenCalled();
});

it("selects the declared control for each field type and keeps partial dates as text", () => {
  const onCommit = vi.fn();

  const graph = {
    nodes: [
      {
        id: "shelves/target.md",
        slug: "target",
        title: "Target",
        collection: "shelves",
        linkCount: 0,
        tags: [],
      },
    ],
    edges: [],
  };

  const fetcher: typeof fetch = async (input) =>
    requestPath(input) === "/api/link-targets" ? Response.json(graph.nodes) : Response.json([]);

  setup(
    <div>
      <ValueEditor
        name="text"
        def={definition("text", "text")}
        value="words"
        onChange={() => {}}
        onCommit={onCommit}
      />
      <ValueEditor
        name="number"
        def={definition("number", "number")}
        value={2}
        onChange={() => {}}
        onCommit={onCommit}
      />
      <ValueEditor
        name="date"
        def={definition("date", "date")}
        value="2026-10-20"
        onChange={() => {}}
        onCommit={onCommit}
      />
      <ValueEditor
        name="partial"
        def={definition("partial", "date")}
        value="2026-10"
        onChange={() => {}}
        onCommit={onCommit}
      />
      <ValueEditor
        name="phase"
        def={definition("phase", "enum", ["raw", "draft"])}
        value="raw"
        onChange={() => {}}
        onCommit={onCommit}
      />
      <ValueEditor
        name="done"
        def={definition("done", "boolean")}
        value={false}
        onChange={() => {}}
        onCommit={onCommit}
      />
      <ValueEditor
        name="link"
        def={definition("link", "link")}
        value="[[target]]"
        onChange={() => {}}
        onCommit={onCommit}
      />
      <ValueEditor
        name="list"
        def={definition("list", "list")}
        value={["one"]}
        onChange={() => {}}
        onCommit={onCommit}
      />
    </div>,
    fetcher,
  );

  expect(screen.getByRole("textbox", { name: "text" }).getAttribute("type")).toBe("text");
  expect(screen.getByRole("textbox", { name: "number" }).getAttribute("inputmode")).toBe("decimal");
  expect(screen.getByRole("button", { name: "date" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "partial" })).toBeTruthy();
  expect(document.querySelector("input[type=date], input[type=number], select")).toBeNull();
  expect(screen.getByRole("combobox", { name: "phase" })).toBeTruthy();
  expect(screen.getByRole("switch", { name: "done" })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "link" })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Add to list" })).toBeTruthy();
});

it("shows raw and readonly properties without edit controls", () => {
  setup(
    <>
      <PropertyField
        item={{ path: "shelves/locked.md", hash: "h", readonly: false }}
        name="nested"
        value={{ raw: "inner: value" }}
        today="2026-10-20"
        resolve={() => null}
      />
      <PropertyField
        item={{ path: "shelves/locked.md", hash: "h", readonly: true }}
        name="caption"
        value="Locked"
        today="2026-10-20"
        resolve={() => null}
      />
    </>,
    async () => Response.json({ commit: "commit01", path: null, hash: null }),
  );
  expect(document.querySelector("pre")?.textContent).toBe("inner: value");
  expect(screen.getAllByText("Edit through the chat")).toHaveLength(2);
  expect(screen.queryByRole("textbox", { name: "nested" })).toBeNull();
});

it("keeps a task checkbox unchanged while its write is pending", async () => {
  let finish: ((response: Response) => void) | undefined;

  const fetcher = vi.fn<typeof fetch>(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );

  setup(
    <TaskCheckbox
      item={{ path: "shelves/task.md", hash: "task-hash", readonly: false }}
      field="finished"
      checked={false}
      label="Done: Task"
    />,
    fetcher,
  );
  const checkbox = screen.getByRole("checkbox", { name: "Done: Task" });
  fireEvent.click(checkbox);
  await waitFor(() => expect(checkbox.getAttribute("aria-busy")).toBe("true"));

  expect(checkbox.getAttribute("aria-checked")).toBe("false");
  expect(checkbox.hasAttribute("disabled")).toBe(true);
  finish?.(Response.json({ commit: "commit01", path: null, hash: null }));
  await waitFor(() => expect(checkbox.getAttribute("aria-busy")).toBe("false"));
});

it("refetches after a 409 and shows the conflict message", async () => {
  let reads = 0;

  const fetcher = vi.fn<typeof fetch>(async (input) => {
    if (requestPath(input) === "/api/today") {
      reads += 1;

      return Response.json(today);
    }

    return Response.json(
      { error: { code: "conflict", message: "The file changed" } },
      { status: 409 },
    );
  });

  setup(<RefetchHarness />, fetcher);
  fireEvent.click(await screen.findByRole("button", { name: "Edit caption" }));
  await userEvent.type(screen.getByRole("textbox", { name: "caption" }), " update");
  fireEvent.blur(screen.getByRole("textbox", { name: "caption" }));
  expect(await screen.findByText("Changed elsewhere — showing the latest version")).toBeTruthy();
  await waitFor(() => expect(reads).toBeGreaterThan(1));
  expect(screen.queryByRole("textbox", { name: "caption" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit caption" }));
});

it("shows a 422 server message", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json(
      { error: { code: "invalid", message: "Choose a declared value" } },
      { status: 422 },
    ),
  );

  setup(<PropertyHarness />, fetcher);
  fireEvent.click(await screen.findByRole("button", { name: "Edit caption" }));
  const input = await screen.findByRole("textbox", { name: "caption" });
  await userEvent.type(input, " invalid");
  fireEvent.blur(input);
  expect(await screen.findByText("Choose a declared value")).toBeTruthy();
});

it("requires all required fields before creating a new item", async () => {
  const requiredCollection = CollectionSchema.parse({
    ...collection,
    fields: collection.fields.map((field) =>
      field.name === "phase" ? { ...field, required: true } : field,
    ),
  });

  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ commit: "commit01", path: "shelves/new.md", hash: "new" }),
  );

  setup(<NewItemDialog collection={requiredCollection} onCreated={() => {}} />, fetcher);
  fireEvent.click(screen.getByRole("button", { name: "New item" }));
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  expect((await screen.findByRole("alert")).textContent).toContain("caption, phase");
  expect(operationPath(fetcher)).toBeUndefined();
  await userEvent.type(screen.getByRole("textbox", { name: "caption" }), "Added title");
  await chooseOption("phase", "First");
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalled());
  expect(requestBody(fetcher)).toEqual({
    collection: "shelves",
    fields: { caption: "Added title", phase: "First" },
  });
});

it("disables source editing when the source is unavailable", () => {
  setup(
    <SourceEditor item={{ path: "shelves/hidden.md", hash: "h", source: null, readonly: false }} />,
    async () => Response.json({ commit: "commit01", path: null, hash: null }),
  );
  expect(screen.getByRole("button", { name: "Edit source" }).hasAttribute("disabled")).toBe(true);
});

it("quick-adds an app-owned task without a vault operation", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({
      id: "task-1",
      title: "Quick note",
      notes: "",
      due: null,
      priority: "normal",
      done: false,
      version: 1,
      sourcePath: null,
      createdAt: "2026-10-20T12:00:00Z",
      updatedAt: "2026-10-20T12:00:00Z",
    }),
  );

  setup(<QuickAdd />, fetcher);
  await userEvent.type(screen.getByRole("textbox", { name: "Quick add" }), "Quick note");
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  // The field also reads the vault's date and the task lists; only the creation is a write.
  const creation = () => fetcher.mock.calls.find(([, init]) => init?.method === "POST");

  await waitFor(() => expect(creation()).toBeDefined());
  expect(creation()?.[0]).toBe("/api/tasks");
  expect(JSON.parse(z.string().parse(creation()?.[1]?.body))).toEqual({
    title: "Quick note",
    notes: "",
    due: null,
    priority: "normal",
    listId: null,
  });
  expect(operationPath(fetcher)).toBeUndefined();
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Quick add" }).getAttribute("value")).toBe(""),
  );
});

it("undoes a commit with the undo endpoint", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ commit: "commit02", path: null, hash: null }),
  );

  setup(<UndoButton commit="abcdef1" label="Undo recent change" />, fetcher);
  fireEvent.click(screen.getByRole("button", { name: "Undo recent change" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalled());
  expect(fetcher.mock.calls[0]?.[0]).toBe("/api/ops/undo");
  expect(requestBody(fetcher)).toEqual({ commit: "abcdef1" });
});

it("keyboard drops a board card and sends the field write", async () => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const label = this.getAttribute("aria-label");

    if (label === "First") return new DOMRect(300, 0, 240, 400);

    if (label === "Second") return new DOMRect(0, 0, 240, 400);

    return new DOMRect(300, 80, 220, 80);
  });

  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ commit: "commit01", path: null, hash: null }),
  );

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const root = createRootRoute({
    component: () => (
      <CollectionBoard
        collection={collection}
        items={items.slice(0, 2)}
        field="phase"
        today="2026-10-20"
      />
    ),
  });

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });

  render(
    <QueryClientProvider client={client}>
      <ApiProvider fetch={fetcher}>
        <PrivateModeProvider>
          <ChatDockProvider>
            <RouterProvider router={router} />
          </ChatDockProvider>
        </PrivateModeProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  const handle = await screen.findByRole("button", { name: "Move Alpha" });

  fireEvent.keyDown(handle, { code: "Space", key: " " });
  await new Promise((resolve) => setTimeout(resolve, 10));
  fireEvent.keyDown(document, { code: "ArrowLeft", key: "ArrowLeft" });
  fireEvent.keyDown(document, { code: "Space", key: " " });

  await waitFor(() => expect(operationPath(fetcher)).toBe("/api/ops/set-field"));
  expect(requestBody(fetcher)).toEqual({
    path: "shelves/alpha.md",
    key: "phase",
    value: "Second",
    baseHash: "abc",
  });
});
