import {
  CockpitWriteRequestSchema,
  type CockpitWriteRequest,
  type DelegationItem,
} from "@brain/shared";
import { z } from "zod";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { Toaster } from "../../src/components/ui/sonner.tsx";
import { ApiProvider } from "../../src/lib/queries.ts";
import { routeTree } from "../../src/routeTree.gen.ts";
import { FakeEventSource, mediaAt, metaFixture, TestResizeObserver } from "../fixtures.ts";

const HOME = `---
title: Home
icon: sparkles
order: 0
---

## Focus area

\`\`\`widget
type: text
title: Mantra
text: Ship **small** things.
\`\`\`

\`\`\`widget
type: teleporter
\`\`\`

\`\`\`widget
type: [broken
\`\`\`
`;

const WORK = "---\ntitle: Work\nicon: briefcase\norder: 10\n---\n";

function files(home = HOME) {
  return {
    theme: { path: ".brain/theme.md", source: "---\nname: Ada\n---\n", hash: "t", exists: true },
    dashboards: [
      { path: ".brain/dashboards/home.md", source: home, hash: "h", exists: true },
      { path: ".brain/dashboards/work.md", source: WORK, hash: "w", exists: true },
    ],
  };
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(path: string, home = HOME, routes: Record<string, () => Response> = {}) {
  const writes: CockpitWriteRequest[] = [];
  let current = home;

  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = z.string().parse(input);
    const override = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));

    if (override) return override[1]();

    if (url.startsWith("/api/cockpit/write")) {
      const body = CockpitWriteRequestSchema.parse(JSON.parse(z.string().parse(init?.body)));

      writes.push(body);

      // The next read sees the write, as on the real server.
      if (body.path === ".brain/dashboards/home.md") current = body.content;

      return Response.json({ commit: "abc1234", path: body.path, hash: "next" });
    }

    if (url.startsWith("/api/cockpit")) return Response.json(files(current));

    if (url.startsWith("/api/meta")) return Response.json(metaFixture);

    if (url.startsWith("/api/link-targets")) return Response.json([]);

    return Response.json([]);
  });

  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient: client },
    defaultPendingMinMs: 0,
  });

  render(
    <QueryClientProvider client={client}>
      <ApiProvider fetch={fetcher}>
        <RouterProvider router={router} />
      </ApiProvider>
    </QueryClientProvider>,
  );

  return { writes, router };
}

function delegation(title: string, over: Partial<DelegationItem> = {}): DelegationItem {
  return {
    id: title,
    team: "ops",
    title,
    lead: { kind: "self", raw: "self" },
    contributors: [],
    assignedBy: null,
    status: "planned",
    due: null,
    nextStep: null,
    result: null,
    resultLink: null,
    sourcePath: "delegations.md",
    line: 1,
    private: false,
    links: [],
    ...over,
  };
}

function openActions() {
  fireEvent.pointerDown(screen.getByRole("button", { name: "Dashboard actions" }), {
    button: 0,
    ctrlKey: false,
  });
}

async function editLayout() {
  openActions();
  fireEvent.click(await screen.findByRole("menuitem", { name: /Edit layout/ }));
}

/** Opens "Name, icon and collections" from the page's menu. */
async function openDetails() {
  openActions();
  fireEvent.click(await screen.findByRole("menuitem", { name: /Name, icon/ }));

  return within(await screen.findByRole("dialog"));
}

describe("dashboards", () => {
  it("renders the home dashboard from its Markdown, including broken and unknown blocks", async () => {
    setup("/");

    expect(await screen.findByRole("heading", { level: 1, name: "Home" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Focus area" })).toBeTruthy();
    expect(await screen.findByText("small")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Mantra" })).toBeTruthy();
    expect(screen.getByText(/Unknown widget type “teleporter”/)).toBeTruthy();
    expect(screen.getByText(/This block could not be read/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Work" }).getAttribute("href")).toBe("/d/work");
  });

  it("floats the page actions over the greeting only when it opens the page", async () => {
    const greeting = "```widget\ntype: hero\nsize: full\n```\n";
    const card = "```widget\ntype: text\ntitle: Mantra\ntext: Breathe.\n```\n";

    setup("/", `---\ntitle: Home\norder: 0\n---\n\n${card}\n${greeting}`);

    // A framed card first: the title row stays, so the actions cannot cover the card's edge.
    expect(await screen.findByRole("heading", { level: 1, name: "Home" })).toBeTruthy();
    expect(document.querySelector("header[data-hero]")).toBeNull();
    cleanup();

    setup("/", `---\ntitle: Home\norder: 0\n---\n\n${greeting}\n${card}`);
    await screen.findByRole("region", { name: "Mantra" });
    expect(document.querySelector("header[data-hero]")).not.toBeNull();
    expect(screen.queryByRole("heading", { level: 1, name: "Home" })).toBeNull();
  });

  it("opens other spaces by name", async () => {
    setup("/d/work");

    expect(await screen.findByRole("heading", { level: 1, name: "Work" })).toBeTruthy();
  });

  it("writes the file back when a widget is removed, keeping a broken block verbatim", async () => {
    const { writes } = setup("/");

    await screen.findByRole("region", { name: "Mantra" });
    await editLayout();

    const remove = await screen.findAllByRole("button", { name: "Remove" });

    // Blocks in order: the heading, Mantra, the unknown widget, the broken one.
    const mantra = remove[1];

    expect(mantra).toBeTruthy();

    if (mantra) fireEvent.click(mantra);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ path: ".brain/dashboards/home.md", baseHash: "h" });
    expect(writes[0]?.content).not.toContain("Mantra");
    expect(writes[0]?.content).toContain("type: teleporter");
    expect(writes[0]?.content).toContain("```widget\ntype: [broken\n```");
    expect(writes[0]?.content).toContain("## Focus area");
  });

  it("never rewrites a dashboard whose frontmatter it cannot read", async () => {
    const { writes } = setup("/d/home", "---\ntitle: [unclosed\n---\n\n## Kept\n");

    expect((await screen.findByRole("alert")).textContent).toContain("could not be read");
    openActions();
    expect(
      (await screen.findByRole("menuitem", { name: /Edit layout/ })).hasAttribute("data-disabled"),
    ).toBe(true);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.keyDown(window, { key: "e" });
    expect(screen.queryByRole("textbox", { name: "Section Markdown" })).toBeNull();
    expect(writes).toHaveLength(0);
  });

  it("opens only web links from a launchpad", async () => {
    setup(
      "/",
      `---
title: Home
order: 0
---

\`\`\`widget
type: links
title: Launchpad
links:
  - "Docs | https://example.com/docs"
  - "Trap | javascript:alert(1)"
\`\`\`
`,
    );

    const docs = await screen.findByRole("link", { name: /Docs/ });

    expect(docs.getAttribute("href")).toBe("https://example.com/docs");
    expect(screen.getByText("Trap").closest("a")).toBeNull();
    expect(screen.getByText("unsupported link")).toBeTruthy();
  });

  it("draws a section's opening heading as a divider and keeps its text below", async () => {
    setup("/", "---\ntitle: Home\norder: 0\n---\n\n## Memory\n\nNotes resurface **daily**.\n");

    expect(await screen.findByRole("heading", { level: 2, name: "Memory" })).toBeTruthy();
    expect(await screen.findByText("daily")).toBeTruthy();
    expect(screen.queryByText(/## Memory/)).toBeNull();
  });

  it("never claims the vault is healthy while the problems cannot be read", async () => {
    setup("/", "---\ntitle: Home\norder: 0\n---\n\n```widget\ntype: problems\n```\n", {
      "/api/problems": () => Response.json({ error: "boom" }, { status: 500 }),
    });

    const region = await screen.findByRole("region", { name: "Vault health" });

    expect(await within(region).findByRole("button", { name: "Retry" })).toBeTruthy();
    expect(within(region).queryByText("All clear")).toBeNull();
  });

  it("sets a widget's height from its edit bar", async () => {
    const { writes } = setup("/");

    await screen.findByRole("region", { name: "Mantra" });
    await editLayout();

    const mantra = screen.getByRole("region", { name: "Mantra" });

    fireEvent.click(await within(mantra).findByRole("button", { name: "Height 3" }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.content).toMatch(/title: Mantra[\s\S]*height: 3/);
  });

  it("shows the save state and undoes layout changes one at a time from the edit bar", async () => {
    const { writes } = setup("/");

    await screen.findByRole("region", { name: "Mantra" });
    await editLayout();

    const bar = await screen.findByRole("region", { name: "Editing this space" });
    const undo = within(bar).getByRole("button", { name: /Undo/ });

    expect(undo.hasAttribute("disabled")).toBe(true);
    fireEvent.click(
      await within(screen.getByRole("region", { name: "Mantra" })).findByRole("button", {
        name: "Height 3",
      }),
    );
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(await within(bar).findByText(/Saved to/)).toBeTruthy();
    fireEvent.click(undo);
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]?.content).not.toMatch(/title: Mantra[\s\S]*height: 3/);
    expect(undo.hasAttribute("disabled")).toBe(true);
  });

  it("puts a removed widget back with Undo, keeping changes made after the removal", async () => {
    // The app's toaster lives in main.tsx, outside the router this test renders.
    render(<Toaster />);
    const { writes } = setup("/");

    await screen.findByRole("region", { name: "Mantra" });
    await editLayout();

    const remove = await screen.findAllByRole("button", { name: "Remove" });

    // The Mantra card (blocks: the heading, Mantra, the unknown widget, the broken one).
    if (remove[1]) fireEvent.click(remove[1]);
    await waitFor(() => expect(writes).toHaveLength(1));

    // Another change before Undo: the unknown widget is made small.
    const small = await screen.findAllByRole("button", { name: "Width s" });

    if (small[0]) fireEvent.click(small[0]);
    await waitFor(() => expect(writes).toHaveLength(2));

    // One toast (the sonner region can mirror it for screen readers).
    const [undo] = await screen.findAllByRole("button", { name: "Undo" });

    if (undo) fireEvent.click(undo);
    await waitFor(() => expect(writes).toHaveLength(3));
    expect(writes[2]?.content).toContain("title: Mantra");
    expect(writes[2]?.content).toMatch(/type: teleporter\nsize: s/);
  });

  it("opens the space details from the file as it is, not a cancelled draft", async () => {
    setup("/d/work");

    await screen.findByRole("heading", { level: 1, name: "Work" });

    fireEvent.change((await openDetails()).getByDisplayValue("Work"), {
      target: { value: "Typed but cancelled" },
    });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const reopened = await openDetails();

    expect(reopened.getByDisplayValue("Work")).toBeTruthy();
    expect(reopened.queryByDisplayValue("Typed but cancelled")).toBeNull();
  });

  it("lists open delegations by urgency, opens each one and counts the rest", async () => {
    setup("/", "---\ntitle: Home\norder: 0\n---\n\n```widget\ntype: delegations\nlimit: 2\n```\n", {
      "/api/delegations": () =>
        Response.json({
          found: true,
          sources: ["delegations.md"],
          warnings: [],
          items: [
            delegation("Undated"),
            delegation("Closed", { status: "done" }),
            delegation("Dated", { due: metaFixture.today }),
            delegation("Undated too", { status: "waiting" }),
          ],
        }),
    });

    const widget = within(await screen.findByRole("region", { name: "Delegations" }));
    const first = await widget.findByRole("link", { name: /^Dated/ });

    expect(first.getAttribute("href")).toContain("id=Dated");
    expect(first.textContent).toContain("Due today");
    expect(widget.queryByText("Closed")).toBeNull();
    expect(widget.getByRole("link", { name: "1 more" })).toBeTruthy();
  });

  it("says a delegation register may be private when it cannot see one", async () => {
    setup("/", "---\ntitle: Home\norder: 0\n---\n\n```widget\ntype: delegations\n```\n", {
      "/api/delegations": () =>
        Response.json({ found: false, sources: [], warnings: [], items: [] }),
    });

    const widget = within(await screen.findByRole("region", { name: "Delegations" }));

    expect(await widget.findByText(/It may be private/)).toBeTruthy();
    fireEvent.click(widget.getByRole("button", { name: "Show private" }));
    expect(await widget.findByText(/No delegation register in this vault yet/)).toBeTruthy();
  });

  it("lists recent changes without repeating their origin, with Undo where it applies", async () => {
    setup("/", "---\ntitle: Home\norder: 0\n---\n\n```widget\ntype: changes\n```\n", {
      "/api/changes": () =>
        Response.json([
          {
            hash: "a".repeat(40),
            shortHash: "aaaaaaa",
            date: new Date().toISOString(),
            origin: "app",
            subject: "app: set status of rivers-of-salt",
            files: ["reading/books/rivers-of-salt.md"],
            undoable: true,
          },
          {
            hash: "b".repeat(40),
            shortHash: "bbbbbbb",
            date: "2026-01-01T10:00:00Z",
            origin: "external",
            subject: "external: import",
            files: ["a.md", "b.md"],
            undoable: false,
          },
        ]),
    });

    const region = await screen.findByRole("region", { name: "Recent changes" });

    expect(await within(region).findByText("set status of rivers-of-salt")).toBeTruthy();
    expect(within(region).getByText("just now")).toBeTruthy();
    expect(within(region).getAllByRole("button", { name: /^Undo/ })).toHaveLength(1);
    expect(within(region).getByText("+1")).toBeTruthy();
  });
});
