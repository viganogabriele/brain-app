import { ItemDetailSchema } from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { ChatDockProvider, useChatDock } from "../src/lib/chat-dock.tsx";
import { ApiProvider, queryKeys } from "../src/lib/queries.ts";
import { routeTree } from "../src/routeTree.gen.ts";
import { FakeEventSource, mediaAt, metaFixture, TestResizeObserver } from "./fixtures.ts";

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const cockpitFixture = {
  theme: { path: ".brain/theme.md", source: "", hash: null, exists: false },
  dashboards: [
    {
      path: ".brain/dashboards/home.md",
      source: "---\ntitle: Home\n---\n",
      hash: null,
      exists: false,
    },
  ],
};

function setup(
  path = "/",
  fetcher: typeof fetch = async (input) =>
    Response.json(input === "/api/cockpit" ? cockpitFixture : metaFixture),
  seed?: (client: QueryClient) => void,
) {
  const fetchSpy = vi.fn(fetcher);

  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  seed?.(client);

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient: client },
    defaultPendingMinMs: 0,
  });

  const view = render(
    <QueryClientProvider client={client}>
      <ApiProvider fetch={fetchSpy}>
        <RouterProvider router={router} />
      </ApiProvider>
    </QueryClientProvider>,
  );

  return { client, router, fetchSpy, ...view };
}

describe("application shell", () => {
  it("renders metadata navigation in order with counts and an active entry", async () => {
    setup();
    await screen.findByRole("link", { name: /^Books\W*4$/ });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Home",
      "Tasks",
      "Today",
      "Graph",
      "Books, 4",
      "Recipes, 3",
      "Notes, 6",
    ]);
    expect(links[0]?.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: /Customize/ }).getAttribute("href")).toBe("/customize");
    expect(
      within(nav)
        .getByRole("link", { name: /^Books\W*4$/ })
        .getAttribute("href"),
    ).toBe("/c/books");
    expect(
      screen.getByRole("link", { name: /^Problems\W*2$/ }).querySelector('[data-slot="badge"]')
        ?.textContent,
    ).toBe(", 2");
  });

  it("changes the meta query key and fetch URL when Show private is toggled", async () => {
    const { client, fetchSpy } = setup("/", async (input) => {
      const target =
        input instanceof Request ? input.url : input instanceof URL ? input.href : input;

      if (target.startsWith("/api/today"))
        return Response.json({
          today: "2026-10-20",
          agenda: [],
          stale: [],
          problemCount: 2,
          recent: [],
          quickAddCollection: null,
        });

      if (target.startsWith("/api/agenda") || target.startsWith("/api/tasks"))
        return Response.json([]);
      const enabled = input === "/api/meta?private=1";

      return Response.json({ ...metaFixture, notesCount: enabled ? 9 : 6 });
    });

    const toggle = await screen.findByRole("switch", { name: "Show private files" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    await screen.findByRole("link", { name: /^Notes\W*9$/ });
    expect(fetchSpy.mock.calls.some(([input]) => input === "/api/meta?private=1")).toBe(true);
    expect(client.getQueryData(queryKeys.meta(true))).toMatchObject({ notesCount: 9 });
    expect(client.getQueryData(queryKeys.meta(false))).toMatchObject({ notesCount: 6 });
    fireEvent.click(toggle);
    await screen.findByRole("link", { name: /^Notes\W*6$/ });
    // Back to the public view: served from the cache, which SSE invalidates when the vault changes.
    expect(fetchSpy.mock.calls.filter(([input]) => input === "/api/meta")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /^Notes\W*9$/ })).toBeNull();
  });

  it("lists conflict files below the header", async () => {
    setup("/", async () =>
      Response.json({
        ...metaFixture,
        sync: {
          ...metaFixture.sync,
          state: "conflict",
          conflictFiles: ["notes/garden-plan.md", "recipes/sourdough.md"],
        },
      }),
    );
    const banner = await screen.findByRole("alert");
    expect(banner.textContent).toContain("notes/garden-plan.md");
    expect(banner.textContent).toContain("recipes/sourdough.md");
    expect(screen.getByRole("button", { name: "Sync conflict" })).toBeTruthy();
  });

  it("toggles the chat pane with both keyboard modifiers and restores main after expansion", async () => {
    setup();
    await screen.findByRole("navigation", { name: "Main navigation" });
    expect(screen.queryByRole("complementary", { name: "Chat pane" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Toggle chat pane" }));
    await screen.findByRole("complementary", { name: "Chat pane" });
    fireEvent.keyDown(window, { key: "j", metaKey: true });
    expect(screen.queryByRole("complementary", { name: "Chat pane" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Home" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "j", ctrlKey: true });
    expect(screen.getByRole("complementary", { name: "Chat pane" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Expand chat pane" }));
    expect(screen.queryByRole("heading", { name: "Home" })).toBeNull();
    fireEvent.keyDown(window, { key: "j", metaKey: true });
    expect(screen.getByRole("heading", { name: "Home" })).toBeTruthy();
  });

  it("opens search with the shortcut and search button and closes with Escape", async () => {
    setup();
    await screen.findByRole("navigation", { name: "Main navigation" });
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(screen.getByRole("dialog", { name: "Search" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Search your vault" }), {
      key: "Escape",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByRole("dialog", { name: "Search" })).toBeTruthy();
  });

  it("navigates with g chords, but not from menus, lists or repeated keys", async () => {
    const { router } = setup();
    await screen.findByRole("navigation", { name: "Main navigation" });
    const listbox = document.createElement("div");
    listbox.setAttribute("role", "listbox");
    listbox.tabIndex = 0;
    document.body.append(listbox);
    fireEvent.keyDown(listbox, { key: "g" });
    fireEvent.keyDown(listbox, { key: "t" });
    fireEvent.keyDown(window, { key: "g", repeat: true });
    fireEvent.keyDown(window, { key: "t" });
    expect(router.state.location.pathname).toBe("/");
    listbox.remove();
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "c" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/customize"));
  });

  it("renders Browse on a 390px phone with collections, tabs and a private lock", async () => {
    vi.stubGlobal("matchMedia", mediaAt(390));
    setup("/browse");
    const nav = await screen.findByRole("navigation", { name: "Browse" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([
      "Home",
      "Tasks",
      "Today",
      "Books, 4",
      "Recipes, 3",
      "Notes, 6",
      "Graph",
      "Problems, 2",
      "Customize",
    ]);
    expect(screen.queryByRole("navigation", { name: "Main navigation" })).toBeNull();
    expect(screen.queryByRole("complementary", { name: "Chat pane" })).toBeNull();
    const tabs = screen.getByRole("navigation", { name: "Bottom tabs" });
    expect(
      within(tabs)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Home", "Chat", "Tasks", "Browse"]);
    expect(within(tabs).getByRole("link", { name: "Browse" }).getAttribute("aria-current")).toBe(
      "page",
    );
    fireEvent.click(screen.getByRole("switch", { name: "Show private files" }));
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Show private files" }).getAttribute("aria-checked"),
      ).toBe("true"),
    );
    fireEvent.click(within(tabs).getByRole("link", { name: "Chat" }));
    await screen.findByRole("textbox", { name: "Draft" });
    expect(screen.queryByRole("complementary", { name: "Chat pane" })).toBeNull();
  });

  it("starts with chat collapsed on a tablet", async () => {
    vi.stubGlobal("matchMedia", mediaAt(900));
    setup();
    await screen.findByRole("link", { name: /^Books\W*4$/ });
    expect(screen.queryByRole("complementary", { name: "Chat pane" })).toBeNull();
    fireEvent.keyDown(window, { key: "j", metaKey: true });
    expect(screen.getByRole("complementary", { name: "Chat pane" })).toBeTruthy();
  });

  it("returns from a phone item to the previous screen", async () => {
    vi.stubGlobal("matchMedia", mediaAt(390));
    const { router } = setup("/browse");
    await screen.findByRole("heading", { name: "Browse" });
    await act(async () => {
      await router.navigate({
        to: "/items/$",
        params: { _splat: "reading/books/the-quiet-garden.md" },
      });
    });
    await screen.findByRole("heading", { name: /Not found or private|Could not load this item/ });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByRole("heading", { name: "Browse" });
  });

  it("makes every placeholder reachable, preserving collection and item params", async () => {
    const { router } = setup("/chat");
    await screen.findByRole("textbox", { name: "Draft" });
    expect(screen.queryByRole("complementary", { name: "Chat pane" })).toBeNull();

    for (const name of ["Notes", "Graph", "Problems"]) {
      await act(async () => {
        await router.navigate({ to: `/${name.toLowerCase()}` });
      });
      expect(await screen.findByRole("heading", { name })).toBeTruthy();
    }

    await act(async () => {
      await router.navigate({ to: "/c/$name", params: { name: "books" } });
    });
    expect(router.state.location.pathname).toBe("/c/books");
    expect(screen.getByRole("main")).toBeTruthy();
    await act(async () => {
      await router.navigate({
        to: "/items/$",
        params: { _splat: "reading/books/the-quiet-garden.md" },
      });
    });
    expect(router.state.location.pathname).toBe("/items/reading/books/the-quiet-garden.md");
    expect(screen.getByRole("main")).toBeTruthy();
  });

  it("shows loading, then an error with a working retry", async () => {
    let finish: ((response: Response) => void) | undefined;

    const fetcher = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );

    setup("/", fetcher);
    await screen.findByRole("status", { name: "Loading dashboard" });
    // The sidebar shows rows the size of the entries to come, not a bare "Collections" heading.
    expect(document.querySelector("[data-nav-placeholder]")).not.toBeNull();
    await act(async () => {
      finish?.(
        Response.json({ error: { code: "internal", message: "Try again" } }, { status: 500 }),
      );
    });
    await screen.findByText("The server could not answer");
    fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
    await act(async () => {
      finish?.(Response.json(metaFixture));
    });
    await screen.findByRole("link", { name: /^Books\W*4$/ });
    const metaCalls = fetcher.mock.calls.filter(([url]) => url === "/api/meta");

    expect(metaCalls).toHaveLength(2);
  });
});

function PrefillEntry() {
  const chat = useChatDock();

  return (
    <>
      <button
        type="button"
        onClick={() =>
          chat.prefill("Ask about [[the-quiet-garden]]", ["reading/books/the-quiet-garden.md"])
        }
      >
        Ask about this
      </button>
      <button type="button" onClick={() => chat.setAttachments([])}>
        Clear attachments
      </button>
      <textarea aria-label="Draft" readOnly value={chat.draft} />
      {chat.attachments.length > 0 && (
        <ul aria-label="Attachments">
          {chat.attachments.map((path) => (
            <li key={path}>{path}</li>
          ))}
        </ul>
      )}
    </>
  );
}

it("prefills the chat dock with a draft and attachments without sending", () => {
  const onPrefill = vi.fn();
  render(
    <ChatDockProvider onPrefill={onPrefill}>
      <PrefillEntry />
    </ChatDockProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Ask about this" }));
  expect(screen.getByDisplayValue("Ask about [[the-quiet-garden]]")).toBeTruthy();
  expect(screen.getByRole("list", { name: "Attachments" }).textContent).toBe(
    "reading/books/the-quiet-garden.md",
  );
  expect(onPrefill).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Clear attachments" }));
  expect(screen.queryByRole("list", { name: "Attachments" })).toBeNull();
});

const detail = (path: string, collection: string | null) =>
  ItemDetailSchema.parse({
    path,
    slug: "the-quiet-garden",
    title: "The Quiet Garden",
    collection,
    fields: {},
    private: false,
    readonly: false,
    hash: "h",
    linkCount: 0,
    body: "",
    source: null,
    frontmatterError: null,
    links: [],
    linked: [],
    problems: [],
    history: [],
  });

const metaOnly: typeof fetch = async (input) =>
  input === "/api/meta" ? Response.json(metaFixture) : new Response("{}", { status: 500 });

describe("breadcrumb", () => {
  it("shows Home, the collection label and the cached item title on an item page", async () => {
    const path = "reading/books/the-quiet-garden.md";

    const { client } = setup(`/items/${path}`, metaOnly, (query) =>
      query.setQueryData(queryKeys.item(path), detail(path, "books")),
    );

    const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
    await waitFor(() =>
      expect(
        within(crumbs)
          .getAllByRole("link")
          .map((link) => link.textContent),
      ).toEqual(["Home", "Books"]),
    );
    expect(within(crumbs).getByRole("link", { name: "Books" }).getAttribute("href")).toBe(
      "/c/books",
    );
    const title = within(crumbs).getByText("The Quiet Garden");
    expect(title.getAttribute("aria-current")).toBe("page");
    expect(title.classList.contains("truncate")).toBe(true);
    expect(client.getQueryData(queryKeys.item(path))).toBeTruthy();
  });

  it("shows Notes for collection-less items and the path while the item loads", async () => {
    const path = "notes/idea.md";
    setup(`/items/${path}`, async (input) =>
      input === "/api/meta" ? Response.json(metaFixture) : new Promise<Response>(() => {}),
    );
    const loading = await screen.findByRole("navigation", { name: "Breadcrumb" });
    await waitFor(() => expect(within(loading).getByText(path)).toBeTruthy());
    expect(within(loading).getAllByRole("link")).toHaveLength(1);
    cleanup();
    setup(`/items/${path}`, metaOnly, (query) =>
      query.setQueryData(queryKeys.item(path), detail(path, null)),
    );
    const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
    await waitFor(() =>
      expect(within(crumbs).getByRole("link", { name: "Notes" }).getAttribute("href")).toBe(
        "/notes",
      ),
    );
    expect(within(crumbs).getByText("The Quiet Garden")).toBeTruthy();
  });

  it("shows Home and the collection label on a collection page", async () => {
    setup("/c/books", metaOnly);
    const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
    await waitFor(() =>
      expect(within(crumbs).getByText("Books").getAttribute("aria-current")).toBe("page"),
    );
    expect(
      within(crumbs)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Home"]);
  });
});
