import { z } from "zod";
import { ItemDetailSchema, type FieldDef } from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { ItemPage } from "../../src/components/item/item-page.tsx";
import { ChatDockProvider, useChatDock } from "../../src/lib/chat-dock.tsx";
import { PrivateModeProvider, usePrivateMode } from "../../src/lib/private-mode.tsx";
import { ApiProvider, queryKeys } from "../../src/lib/queries.ts";
import { Toaster } from "../../src/components/ui/sonner.tsx";
import { mediaAt, metaFixture } from "../fixtures.ts";

function field(name: string, type: FieldDef["type"]): FieldDef {
  return {
    name,
    type,
    values: type === "enum" ? ["draft", "ready"] : null,
    required: false,
    staleAfterDays: null,
    agenda: false,
    declared: true,
  };
}

const meta = {
  ...metaFixture,
  collections: metaFixture.collections.map((collection) =>
    collection.name === "books"
      ? {
          ...collection,
          summary: ["category"],
          fields: [
            field("category", "enum"),
            field("score", "number"),
            field("read", "boolean"),
            field("published", "date"),
            field("related", "link"),
            field("tags", "list"),
            field("empty", "text"),
          ],
        }
      : collection,
  ),
};

const item = ItemDetailSchema.parse({
  path: "reading/books/the-quiet-garden.md",
  slug: "the-quiet-garden",
  title: "The Quiet Garden",
  collection: "books",
  fields: {
    extra: "Additional detail",
    score: 4,
    category: "draft",
    read: true,
    published: "2026-10-19",
    related: "[[small-machines]]",
    tags: ["calm", "short"],
    empty: null,
    nested: { raw: "a:\n  b: c" },
  },
  private: true,
  readonly: true,
  hash: "abc",
  linkCount: 3,
  body: "A book beside [[small-machines|Machines]].",
  source: null,
  frontmatterError: "Invalid YAML",
  links: [
    {
      raw: "[[small-machines|Machines]]",
      target: "small-machines",
      alias: "Machines",
      heading: null,
      resolved: "reading/books/small-machines.md",
      field: null,
    },
  ],
  linked: [
    {
      item: {
        path: "notes/garden-plan.md",
        slug: "garden-plan",
        title: "Garden plan",
        collection: null,
        fields: {},
        private: false,
        readonly: false,
        hash: "n",
        linkCount: 1,
      },
      outgoing: false,
      incoming: true,
    },
    {
      item: {
        path: "reading/books/small-machines.md",
        slug: "small-machines",
        title: "Small Machines",
        collection: "books",
        fields: { category: "ready" },
        private: false,
        readonly: false,
        hash: "b",
        linkCount: 1,
      },
      outgoing: true,
      incoming: true,
    },
    {
      item: {
        path: "recipes/sourdough.md",
        slug: "sourdough",
        title: "Sourdough",
        collection: "recipes",
        fields: {},
        private: false,
        readonly: false,
        hash: "r",
        linkCount: 1,
      },
      outgoing: true,
      incoming: false,
    },
  ],
  problems: [
    {
      id: "p",
      kind: "frontmatter",
      path: "reading/books/the-quiet-garden.md",
      message: "Repair the header",
      field: null,
      line: 1,
    },
  ],
  history: [
    {
      hash: "h",
      shortHash: "h",
      date: "2026-10-19T12:00:00Z",
      origin: "app",
      subject: "Update book",
      files: ["reading/books/the-quiet-garden.md"],
      undoable: true,
    },
  ],
});

function ChatState() {
  const chat = useChatDock();
  const privacy = usePrivateMode();

  return (
    <>
      <output aria-label="Chat draft">{chat.draft}</output>
      <output aria-label="Chat attachments">{chat.attachments.join(",")}</output>
      <output aria-label="Chat open">{String(chat.isOpen)}</output>
      <button type="button" onClick={() => privacy.setPrivate(true)}>
        Enable private
      </button>
    </>
  );
}

function setup(
  fetcher: typeof fetch = async (input) => {
    if (input === "/api/meta") {
      return Response.json(meta);
    }

    return Response.json(item);
  },
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const root = createRootRoute({
    component: () => (
      <>
        <ItemPage path={item.path} />
        <ChatState />
        <Toaster />
      </>
    ),
  });

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });

  const view = render(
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

  return { ...view, router, client };
}

async function openRepository() {
  fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Link GitHub repository" }));

  return screen.findByRole("textbox", { name: "Repository URL" });
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(1280));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("item page", () => {
  it("renders the header, ordered typed properties, and linked markdown body", async () => {
    const { container } = setup();
    await screen.findByRole("heading", { name: item.title });
    const properties = screen.getByRole("region", { name: "Properties" });
    expect(
      within(properties).getByRole("button", { name: "Properties" }).getAttribute("aria-expanded"),
    ).toBe("true");
    await waitFor(() =>
      expect([...properties.querySelectorAll("dt")].map((node) => node.textContent)).toEqual([
        "Category",
        "Score",
        "Read",
        "Published",
        "Related",
        "Tags",
        "Empty",
        "Extra",
        "Nested",
      ]),
    );
    expect(
      within(properties).getByRole("switch", { name: "read" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(within(properties).getByText("4").classList.contains("font-mono")).toBe(true);
    expect(within(properties).getByText("1 day ago").getAttribute("datetime")).toBe("2026-10-19");
    expect(within(properties).getByText("draft").getAttribute("data-slot")).toBe("badge");
    expect(within(properties).getByText("calm")).toBeTruthy();
    expect(within(properties).getByText("short")).toBeTruthy();
    expect(within(properties).getByText("—")).toBeTruthy();
    expect(properties.querySelector("pre")?.textContent).toBe("a:\n  b: c");
    expect(screen.queryByLabelText("Private")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    expect(screen.getByText("Readonly")).toBeTruthy();
    expect(container.querySelector('header a[href="/c/books"]')).toBeTruthy();
    expect(
      (await screen.findByRole("menuitem", { name: "Open in graph" })).getAttribute("href"),
    ).toContain("focus=reading");
    fireEvent.keyDown(await screen.findByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(screen.getByRole("button", { name: "Edit source" }).hasAttribute("disabled")).toBe(true);
    const body = screen.getByRole("region", { name: "Body" });
    expect(within(body).getByRole("link", { name: "Machines" }).getAttribute("href")).toBe(
      "/items/reading/books/small-machines.md",
    );
    expect(within(body).getByRole("alert").textContent).toContain("Invalid YAML");
  });

  it("groups linked items in collection order with notes last and displays history", async () => {
    setup();
    await screen.findByRole("heading", { name: item.title });
    const linked = screen.getByRole("region", { name: "Linked" });
    await waitFor(() =>
      expect(
        within(linked)
          .getAllByRole("heading", { level: 3 })
          .map((node) => node.textContent),
      ).toEqual(["Books1", "Recipes1", "Notes1"]),
    );
    expect(within(linked).getByText("ready")).toBeTruthy();
    const history = screen.getByRole("region", { name: "History" });
    expect(
      within(history)
        .getByRole("button", { name: /History/ })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    fireEvent.click(within(history).getByRole("button", { name: /History/ }));
    expect(within(history).getByText("app")).toBeTruthy();
    expect(within(history).getByText("Update book")).toBeTruthy();
    expect(within(history).getByText("1 day ago")).toBeTruthy();
    expect(
      within(history).getByRole("button", { name: "Undo Update book" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  it("keeps linked items whose collection the meta does not list", async () => {
    setup(async (input) =>
      input === "/api/meta"
        ? Response.json({
            ...meta,
            collections: meta.collections.filter((collection) => collection.name !== "recipes"),
          })
        : Response.json(item),
    );
    await screen.findByRole("heading", { name: item.title });
    const linked = screen.getByRole("region", { name: "Linked" });
    await waitFor(() =>
      expect(
        within(linked)
          .getAllByRole("heading", { level: 3 })
          .map((node) => node.textContent),
      ).toEqual(["Books1", "recipes1", "Notes1"]),
    );
    expect(within(linked).getByRole("link", { name: /Sourdough/ })).toBeTruthy();
  });

  it("prefills Fix and Ask with the item attached and opens chat", async () => {
    setup();
    await screen.findByRole("heading", { name: item.title });
    fireEvent.click(screen.getByText("1 item to review"));
    fireEvent.click(await screen.findByRole("button", { name: "Fix" }));
    expect(screen.getByLabelText("Chat draft").textContent).toBe(
      "Fix this problem in [[the-quiet-garden]]: Repair the header",
    );
    expect(screen.getByLabelText("Chat attachments").textContent).toBe(item.path);
    fireEvent.click(screen.getByRole("button", { name: "Ask about this" }));
    expect(screen.getByLabelText("Chat draft").textContent).toBe("");
    expect(screen.getByLabelText("Chat attachments").textContent).toBe(item.path);
    expect(screen.getByLabelText("Chat open").textContent).toBe("true");
  });

  it("opens repository linking with the latest hash and resets the form on reopening", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (input === "/api/meta") return Response.json(meta);

      if (input === "/api/ops/set-fields")
        return Response.json(
          { error: { code: "conflict", message: "Changed elsewhere" } },
          { status: 409 },
        );

      return Response.json({ ...item, readonly: false });
    });

    const { client } = setup(fetcher);
    await screen.findByRole("heading", { name: item.title });
    act(() => {
      client.setQueryData(queryKeys.item(item.path, false), {
        ...item,
        readonly: false,
        hash: "latest",
      });
    });

    fireEvent.change(await openRepository(), {
      target: { value: "https://github.com/owner/repo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save repository" }));
    await waitFor(() =>
      expect(fetcher.mock.calls.some(([input]) => input === "/api/ops/set-fields")).toBe(true),
    );
    const write = fetcher.mock.calls.find(([input]) => input === "/api/ops/set-fields");
    expect(JSON.parse(z.string().parse(write?.[1]?.body))).toMatchObject({
      baseHash: "latest",
      path: item.path,
    });
    await screen.findByRole("alert");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const url = await openRepository();
    expect(url.getAttribute("value")).toBe("");
    expect(within(screen.getByRole("dialog")).queryByRole("alert")).toBeNull();
  });

  it("switches to chat on the phone", async () => {
    vi.stubGlobal("matchMedia", mediaAt(390));
    const { router } = setup();
    fireEvent.click(await screen.findByRole("button", { name: "Ask about this" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/chat"));
  });

  it("shows Not found or private with a Today link on 404", async () => {
    setup(async (input) =>
      input === "/api/meta"
        ? Response.json(meta)
        : Response.json({ error: { code: "not_found", message: "Missing" } }, { status: 404 }),
    );
    expect(await screen.findByRole("heading", { name: "Not found or private" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Today" }).getAttribute("href")).toBe("/");
  });

  it("copies visible bodies for the item and outgoing files, skips failed and incoming files, and confirms count", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.assign(navigator, { clipboard: { writeText } });

    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (input === "/api/meta") {
        return Response.json(meta);
      }

      if (input === "/api/items/reading/books/small-machines.md") {
        return Response.json({
          ...item,
          path: "reading/books/small-machines.md",
          body: "Visible linked text",
        });
      }

      if (input === "/api/items/recipes/sourdough.md") {
        return Response.json({}, { status: 404 });
      }

      return Response.json(item);
    });

    setup(fetcher);
    await screen.findByRole("heading", { name: item.title });
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Copy as context" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        '<file path="reading/books/the-quiet-garden.md">\nA book beside [[small-machines|Machines]].\n</file>\n\n<file path="reading/books/small-machines.md">\nVisible linked text\n</file>',
      ),
    );
    expect(fetcher.mock.calls.some(([input]) => input === "/api/items/notes/garden-plan.md")).toBe(
      false,
    );
    expect(await screen.findByText("Copied 2 files as context")).toBeTruthy();
  });
});

it.each([
  ["\n  \n#   tHE QUIET garden  \n\nBody text\n\n# The Quiet Garden", 1],
  ["\n# The Quiet Garden\n\nBody text", 0],
  ["# A different title\n\nBody text", 1],
  ["## The Quiet Garden\n\nBody text", 1],
  ["Intro\n\n# The Quiet Garden", 1],
])("only hides a matching initial level-one title in the body: %s", async (body, headings) => {
  const { client } = setup(async (input) =>
    Response.json(
      input === "/api/meta" ? meta : { ...item, body, frontmatterError: null, problems: [] },
    ),
  );

  await screen.findByRole("region", { name: "Body" });
  const region = screen.getByRole("region", { name: "Body" });
  expect(
    within(region)
      .queryAllByRole("heading")
      .filter((heading) => /^H[12]$/.test(heading.tagName)),
  ).toHaveLength(headings);
  expect(client.getQueryData(["item", item.path, { private: false }])).toMatchObject({ body });
});
