import {
  AppTaskSchema,
  ItemDetailSchema,
  ProjectIssueSchema,
  type AppTask,
  type ProjectIssue,
} from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { ApiProvider, queryKeys } from "../../src/lib/queries.ts";
import { routeTree } from "../../src/routeTree.gen.ts";
import { FakeEventSource, mediaAt, metaFixture, TestResizeObserver } from "../fixtures.ts";

beforeEach(() => {
  vi.stubGlobal("matchMedia", mediaAt(1280));
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const projectCollection = {
  name: "projects",
  folder: "work/projects",
  label: "Projects",
  icon: "folder",
  color: "blue" as const,
  titleField: "title",
  summary: ["status"],
  fields: [],
  views: [{ type: "table" as const, sort: null }],
  doneField: null,
  issues: true,
  template: null,
  count: 2,
  declared: true,
};

const metaWithProjects = {
  ...metaFixture,
  collections: [projectCollection, ...metaFixture.collections],
};

const alphaItem = ItemDetailSchema.parse({
  path: "work/projects/alpha.md",
  slug: "alpha",
  title: "Alpha App",
  collection: "projects",
  fields: { status: "active" },
  private: false,
  readonly: false,
  hash: "item-hash",
  linkCount: 0,
  body: "Project notes.",
  source: "---\ntitle: Alpha App\n---\n\nProject notes.\n",
  frontmatterError: null,
  links: [],
  linked: [],
  problems: [],
  history: [],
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

const linkNodes = [
  {
    id: "work/projects/alpha.md",
    slug: "alpha",
    title: "Alpha App",
    collection: "projects",
    linkCount: 0,
    tags: [],
  },
  {
    id: "work/projects/beta.md",
    slug: "beta",
    title: "Beta CLI",
    collection: "projects",
    linkCount: 0,
    tags: [],
  },
];

function makeIssue(overrides: Partial<ProjectIssue>): ProjectIssue {
  return ProjectIssueSchema.parse({
    id: "iss-1",
    path: ".brain/issues/alpha/iss-1.md",
    hash: "hash-1",
    projectPath: "work/projects/alpha.md",
    projectSlug: "alpha",
    projectTitle: "Alpha App",
    projectCollection: "projects",
    title: "Default issue",
    description: "",
    type: "idea",
    priority: "normal",
    status: "evaluating",
    archived: false,
    archivedAt: null,
    createdAt: "2026-10-18T10:00:00.000Z",
    updatedAt: "2026-10-18T10:00:00.000Z",
    taskId: null,
    private: false,
    ...overrides,
  });
}

function readBody(init?: RequestInit) {
  const raw = z.string().safeParse(init?.body);

  return JSON.parse(raw.success ? raw.data : "{}");
}

function createHarness(initialPath: string, seedIssues: ProjectIssue[]) {
  let issues = [...seedIssues];
  let tasks: AppTask[] = [];
  let seq = 10;

  const fetcher: typeof fetch = async (input, init) => {
    const rawUrl = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
    const url = new URL(rawUrl, "http://localhost");
    const method = init?.method ?? "GET";

    if (url.pathname === "/api/cockpit") return Response.json(cockpitFixture);

    if (url.pathname === "/api/meta") return Response.json(metaWithProjects);

    if (url.pathname === "/api/link-targets") return Response.json(linkNodes);

    if (url.pathname === "/api/task-lists") return Response.json([]);

    if (url.pathname === "/api/tasks" && method === "GET") return Response.json(tasks);

    if (url.pathname === "/api/items/work/projects/alpha.md") return Response.json(alphaItem);

    if (url.pathname === "/api/issues" && method === "GET") {
      return Response.json(issues);
    }

    if (url.pathname === "/api/issues" && method === "POST") {
      const body = z
        .object({
          projectPath: z.string(),
          title: z.string(),
          description: z.string().optional(),
          type: z.enum(["idea", "proposal", "improvement", "feature", "bug"]).optional(),
          priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
          status: z.enum(["evaluating", "todo", "in-progress", "done"]).optional(),
        })
        .parse(readBody(init));

      seq += 1;
      const type = body.type ?? "idea";

      const created = makeIssue({
        id: `iss-${seq}`,
        hash: `hash-${seq}`,
        projectPath: body.projectPath,
        projectSlug: body.projectPath.includes("beta") ? "beta" : "alpha",
        projectTitle: body.projectPath.includes("beta") ? "Beta CLI" : "Alpha App",
        title: body.title,
        description: body.description ?? "",
        type,
        priority: body.priority ?? "normal",
        status: body.status ?? (type === "idea" || type === "proposal" ? "evaluating" : "todo"),
      });

      issues = [created, ...issues];

      return Response.json(created, { status: 201 });
    }

    if (url.pathname.startsWith("/api/issues/") && url.pathname.endsWith("/convert-to-task")) {
      const id = decodeURIComponent(
        url.pathname.slice("/api/issues/".length, -"/convert-to-task".length),
      );

      const current = issues.find((entry) => entry.id === id);

      if (!current)
        return Response.json({ error: { code: "not-found", message: "Missing" } }, { status: 404 });

      const body = z
        .object({
          title: z.string().optional(),
          notes: z.string().optional(),
          priority: z.enum(["low", "normal", "high"]).optional(),
        })
        .parse(readBody(init));

      seq += 1;

      const task = AppTaskSchema.parse({
        id: `task-${seq}`,
        title: body.title ?? current.title,
        notes: body.notes ?? "",
        due: null,
        priority: body.priority ?? "normal",
        listId: null,
        done: false,
        version: 1,
        createdAt: "2026-10-20T12:00:00.000Z",
        updatedAt: "2026-10-20T12:00:00.000Z",
        sourcePath: null,
      });

      tasks = [task, ...tasks];

      const updated: ProjectIssue = {
        ...current,
        hash: `hash-${seq}`,
        taskId: task.id,
        status: current.status === "evaluating" ? "todo" : current.status,
      };

      issues = issues.map((entry) => (entry.id === id ? updated : entry));

      return Response.json({ issue: updated, task }, { status: 201 });
    }

    if (url.pathname.startsWith("/api/issues/") && method === "POST") {
      const id = decodeURIComponent(url.pathname.slice("/api/issues/".length));
      const current = issues.find((entry) => entry.id === id);

      if (!current)
        return Response.json({ error: { code: "not-found", message: "Missing" } }, { status: 404 });

      const patch = z
        .object({
          status: z.enum(["evaluating", "todo", "in-progress", "done"]).optional(),
          archived: z.boolean().optional(),
        })
        .parse(readBody(init));

      seq += 1;

      const updated: ProjectIssue = {
        ...current,
        ...patch,
        hash: `hash-${seq}`,
      };

      issues = issues.map((entry) => (entry.id === id ? updated : entry));

      return Response.json(updated);
    }

    return Response.json({});
  };

  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  client.setQueryData(queryKeys.meta(false), metaWithProjects);

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
    context: { queryClient: client },
    defaultPendingMinMs: 0,
  });

  const view = render(
    <QueryClientProvider client={client}>
      <ApiProvider fetch={fetcher}>
        <RouterProvider router={router} />
      </ApiProvider>
    </QueryClientProvider>,
  );

  return { client, router, getTasks: () => tasks, ...view };
}

describe("internal project issues UI", () => {
  it("renders a dedicated section on project pages with quick capture, idea promotion and task conversion", async () => {
    const harness = createHarness("/items/work/projects/alpha.md", [
      makeIssue({
        id: "iss-idea",
        title: "Explore voice notes",
        type: "idea",
        status: "evaluating",
      }),
      makeIssue({
        id: "iss-bug",
        title: "Fix mobile focus ring",
        type: "bug",
        priority: "high",
        status: "todo",
      }),
    ]);

    const section = await screen.findByRole("region", { name: "Internal issues" });
    expect(await within(section).findByText("Actionable work")).toBeTruthy();
    expect(within(section).getByText("Ideas to evaluate")).toBeTruthy();
    expect(within(section).getByText("Explore voice notes")).toBeTruthy();
    expect(within(section).getByText("Fix mobile focus ring")).toBeTruthy();

    // Quick-add a bug directly on the project page: the choices appear with the field in use.
    expect(within(section).queryByRole("group", { name: "Issue type" })).toBeNull();
    const input = within(section).getByRole("textbox", { name: "New internal issue title" });
    fireEvent.focus(input);
    const typeGroup = within(section).getByRole("group", { name: "Issue type" });
    fireEvent.click(within(typeGroup).getByRole("button", { name: "Bug" }));

    fireEvent.change(input, { target: { value: "Prevent duplicate submits" } });
    fireEvent.submit(input.closest("form") ?? input);

    await within(section).findByText("Prevent duplicate submits");

    // Promote an evaluating idea into To do with one click.
    fireEvent.click(
      within(section).getByRole("button", { name: "Move Explore voice notes to To do" }),
    );

    await waitFor(() =>
      expect(
        within(section).queryByRole("button", { name: "Move Explore voice notes to To do" }),
      ).toBeNull(),
    );

    // Convert an issue to a task via the dialog.
    fireEvent.click(
      within(section).getByRole("button", { name: "Convert Fix mobile focus ring to task" }),
    );

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));

    await waitFor(() => expect(harness.getTasks()).toHaveLength(1));
    expect(harness.getTasks()[0]?.title).toBe("Fix mobile focus ring");
    await within(section).findByText("In tasks");
  });

  it("supports searching and filtering by stage on the global issues page", async () => {
    const { router } = createHarness("/issues", [
      makeIssue({
        id: "iss-a",
        projectPath: "work/projects/alpha.md",
        projectSlug: "alpha",
        projectTitle: "Alpha App",
        title: "Offline mode idea",
        type: "idea",
        status: "evaluating",
      }),
      makeIssue({
        id: "iss-b",
        projectPath: "work/projects/beta.md",
        projectSlug: "beta",
        projectTitle: "Beta CLI",
        title: "Crash on empty config",
        type: "bug",
        priority: "urgent",
        status: "todo",
      }),
      makeIssue({
        id: "iss-c",
        projectPath: "work/projects/beta.md",
        projectSlug: "beta",
        projectTitle: "Beta CLI",
        title: "Old archived note",
        type: "proposal",
        status: "done",
        archived: true,
        archivedAt: "2026-10-19T00:00:00.000Z",
      }),
    ]);

    await screen.findByRole("heading", { name: "Issues" });
    expect(await screen.findByText("Offline mode idea")).toBeTruthy();
    expect(screen.getByText("Crash on empty config")).toBeTruthy();
    expect(screen.queryByText("Old archived note")).toBeNull();

    // A link can open one part of the active issues; its tab shows only then.
    const stageGroup = screen.getByRole("group", { name: "Filter issues by stage" });
    expect(within(stageGroup).queryByRole("button", { name: /To evaluate/ })).toBeNull();
    await act(async () => {
      await router.navigate({ to: "/issues", search: { stage: "evaluating" } });
    });
    await waitFor(() => expect(screen.queryByText("Crash on empty config")).toBeNull());
    expect(screen.getByText("Offline mode idea")).toBeTruthy();
    expect(within(stageGroup).getByRole("button", { name: /To evaluate/ })).toBeTruthy();

    // Switch to Archived stage.
    fireEvent.click(within(stageGroup).getByRole("button", { name: /Archived/ }));
    expect(await screen.findByText("Old archived note")).toBeTruthy();

    // Switch back to Active and search by text.
    fireEvent.click(within(stageGroup).getByRole("button", { name: /Active/ }));
    await screen.findByText("Crash on empty config");
    const search = screen.getByRole("searchbox", { name: "Search issues" });
    fireEvent.change(search, { target: { value: "Crash" } });
    await waitFor(() => expect(screen.queryByText("Offline mode idea")).toBeNull());
    expect(screen.getByText("Crash on empty config")).toBeTruthy();
  });
});
