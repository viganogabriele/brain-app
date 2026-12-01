import { CockpitWriteRequestSchema, type CockpitWriteRequest } from "@brain/shared";
import { z } from "zod";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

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

function setup(path: string, home = HOME) {
  const writes: CockpitWriteRequest[] = [];

  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = z.string().parse(input);

    if (url.startsWith("/api/cockpit/write")) {
      const body = CockpitWriteRequestSchema.parse(JSON.parse(z.string().parse(init?.body)));

      writes.push(body);

      return Response.json({ commit: "abc1234", path: body.path, hash: "next" });
    }

    if (url.startsWith("/api/cockpit")) return Response.json(files(home));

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
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));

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
    expect(screen.getByRole("button", { name: "Edit" }).hasAttribute("disabled")).toBe(true);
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
});
