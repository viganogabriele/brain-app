import {
  SendMessageRequestSchema,
  UpdateThreadRequestSchema,
  type Message,
  type Run,
  type ServerEvent,
  type Thread,
  type ThreadDetail,
} from "@brain/shared";
import type { ReactNode } from "react";
import { z } from "zod";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useNavigate,
} from "@tanstack/react-router";
import { act, render } from "@testing-library/react";

import { useChatEvents } from "../../src/lib/chat.ts";
import { ChatPanel } from "../../src/components/chat/chat-panel.tsx";
import { ChatDockProvider, useChatDock } from "../../src/lib/chat-dock.tsx";
import { ChatApiProvider } from "../../src/lib/chat.ts";
import { PrivateModeProvider } from "../../src/lib/private-mode.tsx";
import { ApiProvider } from "../../src/lib/queries.ts";
import { useSSE, type EventSourceFactory } from "../../src/lib/sse.ts";
import { FakeEventSource } from "../fixtures.ts";

export const threadFixture: Thread = {
  id: "t1",
  title: "Garden notes",
  model: "default",
  pinnedProvider: null,
  pinnedUntil: null,
  createdAt: "2026-10-20T10:00:00Z",
  updatedAt: "2026-10-20T10:01:00Z",
};

export const runFixture: Run = {
  id: "r1",
  threadId: "t1",
  messageId: "m1",
  status: "no_changes",
  provider: "claude",
  model: "sonnet",
  continues: null,
  fallbackReason: null,
  createdAt: threadFixture.createdAt,
  startedAt: threadFixture.createdAt,
  finishedAt: threadFixture.updatedAt,
  change: null,
  error: null,
};

export const messageFixture: Message = {
  id: "m2",
  threadId: "t1",
  role: "assistant",
  text: "Ready.",
  attachments: [],
  runId: "r1",
  tools: [],
  createdAt: threadFixture.updatedAt,
};

export function changedRun(status: Run["status"]): Run {
  return {
    ...runFixture,
    status,
    change: {
      files: [
        { path: "notes/garden.md", status: "modified", oldPath: null, additions: 3, deletions: 1 },
      ],
      additions: 3,
      deletions: 1,
      newProblems: [],
      reviewReasons: status === "needs_review" ? ["deletes a file", "Requires approval"] : [],
      commit: status === "applied" ? "abcdef1234" : null,
      undoCommit: null,
    },
  };
}

export function completedDetail(run: Run = runFixture): ThreadDetail {
  return { thread: { ...threadFixture }, messages: [{ ...messageFixture }], runs: [run] };
}

function Prefill() {
  const dock = useChatDock();

  return (
    <>
      <button type="button" onClick={() => dock.prefill("Explain [[garden]]", ["notes/garden.md"])}>
        Prefill
      </button>
      <output aria-label="Dock draft">{dock.draft}</output>
    </>
  );
}

function Dock({ children }: { children: ReactNode }) {
  const navigate = useNavigate();

  return (
    <ChatDockProvider
      onPrefill={() => {
        if (window.matchMedia("(max-width: 767px)").matches) void navigate({ to: "/chat" });
      }}
    >
      {children}
    </ChatDockProvider>
  );
}

function Stream({ factory }: { factory: EventSourceFactory }) {
  useSSE(factory);
  useChatEvents();

  return null;
}

export function setupChat({
  initial = { thread: { ...threadFixture }, messages: [], runs: [] },
  path = "/chat?thread=t1",
  failure = null,
}: {
  initial?: ThreadDetail;
  path?: string;
  failure?: string | null;
} = {}) {
  const state = { detail: initial, failure };
  const requests: { path: string; method: string; body: string | null }[] = [];

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  const source = new FakeEventSource("/api/events");
  const factory: EventSourceFactory = () => source;

  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : z.string().parse(input),
      "http://local",
    );

    const body = z.string().nullish().parse(init?.body) ?? null;
    const method = init?.method ?? "GET";
    requests.push({ path: `${url.pathname}${url.search}`, method, body });

    if (state.failure && method !== "GET")
      return Response.json(
        { error: { code: "internal", message: state.failure } },
        { status: 500 },
      );

    if (url.pathname === "/api/chat/models")
      return Response.json([
        { value: "default", label: "Sonnet", provider: "claude" },
        { value: "deep", label: "Opus", provider: "claude" },
        { value: "codex:gpt-test", label: "GPT test", provider: "codex" },
      ]);

    if (url.pathname === "/api/graph")
      return Response.json({
        nodes: [
          {
            id: "notes/garden.md",
            slug: "garden",
            title: "The garden",
            collection: null,
            linkCount: 0,
            tags: [],
          },
        ],
        edges: [],
      });

    if (url.pathname === "/api/threads") {
      if (method === "POST") {
        state.detail = {
          thread: { ...threadFixture, id: "t2", title: "New conversation" },
          messages: [],
          runs: [],
        };

        return Response.json(state.detail.thread);
      }

      return Response.json([state.detail.thread]);
    }

    if (url.pathname.endsWith("/messages")) {
      const request = SendMessageRequestSchema.parse(JSON.parse(body ?? "null"));

      const message: Message = {
        ...messageFixture,
        id: "m1",
        role: "user",
        runId: null,
        threadId: state.detail.thread.id,
        text: request.text,
        attachments: request.attachments,
      };

      const run: Run = {
        ...runFixture,
        threadId: state.detail.thread.id,
        status: "running",
        finishedAt: null,
      };

      state.detail.messages.push(message);
      state.detail.runs.push(run);

      return Response.json({ message, run });
    }

    if (url.pathname.startsWith("/api/threads/")) {
      if (method === "PATCH") {
        state.detail.thread = {
          ...state.detail.thread,
          ...UpdateThreadRequestSchema.parse(JSON.parse(body ?? "null")),
        };

        return Response.json(state.detail.thread);
      }

      return Response.json(state.detail);
    }

    if (url.pathname.endsWith("/diff"))
      return Response.json([
        { path: "notes/garden.md", diff: "@@ -1 +1 @@\n-old line\n+new line" },
      ]);

    if (url.pathname === "/api/ops/undo") {
      state.detail.runs = state.detail.runs.map((run) =>
        run.change ? { ...run, change: { ...run.change, undoCommit: "1234abcdef" } } : run,
      );

      return Response.json({ commit: "1234abcdef", path: null, hash: null });
    }

    const action = url.pathname.split("/").at(-1);
    const run = state.detail.runs[0];

    if (run && (action === "stop" || action === "approve" || action === "reject")) {
      const next: Run = {
        ...run,
        status: action === "stop" ? "stopped" : action === "approve" ? "applied" : "rejected",
      };

      state.detail.runs[0] = next;

      return Response.json(next);
    }

    return Response.json(
      { error: { code: "not-found", message: "Unknown test route" } },
      { status: 404 },
    );
  };

  const root = createRootRoute({
    component: () => (
      <QueryClientProvider client={client}>
        <PrivateModeProvider>
          <ApiProvider fetch={fetcher}>
            <ChatApiProvider fetch={fetcher}>
              <Dock>
                <Stream factory={factory} />
                <Prefill />
                <Outlet />
              </Dock>
            </ChatApiProvider>
          </ApiProvider>
        </PrivateModeProvider>
      </QueryClientProvider>
    ),
  });

  const chat = createRoute({ getParentRoute: () => root, path: "/chat", component: ChatPanel });

  const item = createRoute({
    getParentRoute: () => root,
    path: "/items/$",
    component: () =>
      window.matchMedia("(min-width: 768px)").matches ? <ChatPanel /> : <p>Opened item</p>,
  });

  const pane = createRoute({ getParentRoute: () => root, path: "/pane", component: ChatPanel });

  const router = createRouter({
    routeTree: root.addChildren([chat, item, pane]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });

  const view = render(<RouterProvider router={router} />);

  function emit(event: ServerEvent) {
    if (event.type === "run")
      state.detail.runs = [
        ...state.detail.runs.filter((run) => run.id !== event.run.id),
        event.run,
      ];

    if (event.type === "message")
      state.detail.messages = [
        ...state.detail.messages.filter((message) => message.id !== event.message.id),
        event.message,
      ];
    act(() => source.emit(event.type, JSON.stringify(event)));
  }

  return { ...view, state, requests, emit, source, client, router };
}
