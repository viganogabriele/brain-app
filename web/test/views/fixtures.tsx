import {
  CollectionSchema,
  FieldDefSchema,
  ItemSummarySchema,
  TodaySchema,
  type FieldDef,
  type Fields,
  type ItemSummary,
} from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";

import { ChatDockProvider } from "../../src/lib/chat-dock.tsx";
import { PrivateModeProvider } from "../../src/lib/private-mode.tsx";
import { ApiProvider } from "../../src/lib/queries.ts";
import { routeTree } from "../../src/routeTree.gen.ts";
import { FakeEventSource, metaFixture } from "../fixtures.ts";

export function field(name: string, type: FieldDef["type"], extra: Partial<FieldDef> = {}) {
  return FieldDefSchema.parse({
    name,
    type,
    values: null,
    required: false,
    staleAfterDays: null,
    agenda: false,
    declared: true,
    ...extra,
  });
}

export const collection = CollectionSchema.parse({
  ...metaFixture.collections[0],
  name: "shelves",
  folder: "shelves",
  label: "Shelves",
  titleField: "caption",
  summary: ["phase", "score"],
  fields: [
    field("caption", "text"),
    field("score", "number"),
    field("when", "date", { agenda: true }),
    field("phase", "enum", { values: ["Second", "First"] }),
  ],
  count: 4,
});

export function item(title: string, fields: Fields = {}, extra: Partial<ItemSummary> = {}) {
  return ItemSummarySchema.parse({
    path: `shelves/${title.toLowerCase()}.md`,
    slug: title.toLowerCase(),
    title,
    collection: collection.name,
    fields,
    private: false,
    readonly: false,
    hash: "abc",
    linkCount: 2,
    ...extra,
  });
}

export const items = [
  item("Alpha", { score: 3, when: "2026-10-19", phase: "First" }),
  item("Beta", { score: 12, when: "2026-10-02", phase: "Second" }, { private: true }),
  item("Gamma", { score: null, when: null, phase: "Odd" }),
  item("Delta", { score: 6, when: "2026-10", phase: null }),
];

export const today = TodaySchema.parse({
  today: "2026-10-20",
  agenda: [],
  stale: [],
  problemCount: 2,
  recent: [],
  quickAddCollection: null,
});

export function requestPath(input: RequestInfo | URL): string {
  return input instanceof Request ? input.url : input.toString();
}

export function fetchFixture(path: RequestInfo | URL) {
  const url = new URL(requestPath(path), "http://local");

  switch (url.pathname) {
    case "/api/meta":
      return Response.json({ ...metaFixture, collections: [collection] });
    case "/api/collections/shelves/items":
      return Response.json(items);
    case "/api/today":
      return Response.json(today);
    case "/api/notes":
      return Response.json([item("Loose", {}, { collection: null, path: "loose.md" })]);
    case "/api/task-lists":
    case "/api/tasks":
      return Response.json([]);
    case "/api/agenda":
      return Response.json([]);
    case "/api/link-targets":
      return Response.json(
        items.map((entry) => ({
          id: entry.path,
          slug: entry.slug,
          title: entry.title,
          collection: entry.collection,
          linkCount: entry.linkCount,
          tags: [],
        })),
      );
    case "/api/graph":
      return Response.json({
        nodes: items.map((entry) => ({
          id: entry.path,
          slug: entry.slug,
          title: entry.title,
          collection: entry.collection,
          linkCount: entry.linkCount,
          tags: [],
        })),
        edges: [],
      });
    default:
      return Response.json(
        { error: { code: "not-found", message: "Missing fixture" } },
        { status: 404 },
      );
  }
}

export function setup(path: string, fetcher: typeof fetch = async (input) => fetchFixture(input)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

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

  return { router, client };
}

export function mount(content: ReactNode) {
  const root = createRootRoute({ component: () => content });

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });

  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ApiProvider fetch={async (input) => fetchFixture(input)}>
        <PrivateModeProvider>
          <ChatDockProvider>
            <RouterProvider router={router} />
          </ChatDockProvider>
        </PrivateModeProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
}

export { FakeEventSource };
