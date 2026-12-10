import { AppTaskSchema } from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it } from "vite-plus/test";

import { PrivateModeProvider } from "../src/lib/private-mode.tsx";
import { ApiProvider } from "../src/lib/queries.ts";
import { taskRowKey, useCreateTask, useTasks } from "../src/lib/tasks.ts";

const created = AppTaskSchema.parse({
  id: "task-1",
  title: "Water plants",
  notes: "",
  due: null,
  priority: "normal",
  listId: null,
  done: false,
  version: 1,
  createdAt: "2026-10-20T08:00:00.000Z",
  updatedAt: "2026-10-20T08:00:00.000Z",
  sourcePath: null,
});

it.each(["mixed", "refetched", "empty"] as const)(
  "keeps a confirmed task visible with a %s cache before the response",
  async (state) => {
    const resolvers: (() => void)[] = [];
    const gate = new Promise<void>((resolve) => resolvers.push(resolve));
    let server: unknown[] = [];

    const fetcher: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();

      if (init?.method === "POST" && url.endsWith("/api/tasks")) {
        server = [created];
        await gate;

        return Response.json(created);
      }

      return Response.json(server);
    };

    const snapshots: string[][] = [];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    client.getQueryCache().subscribe(() => {
      const data = client.getQueryData<{ id: string }[]>(["tasks"]);

      if (data) snapshots.push(data.map((task) => task.id));
    });

    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <PrivateModeProvider>
          <ApiProvider fetch={fetcher}>{children}</ApiProvider>
        </PrivateModeProvider>
      </QueryClientProvider>
    );

    const { result } = renderHook(() => ({ tasks: useTasks(), create: useCreateTask() }), {
      wrapper,
    });

    await waitFor(() => expect(result.current.tasks.data).toEqual([]));
    act(() =>
      result.current.create.mutate({
        title: "Water plants",
        notes: "",
        due: null,
        priority: "normal",
        listId: null,
      }),
    );
    await waitFor(() => expect(result.current.tasks.data).toHaveLength(1));

    // The server event refetches while the create response is still in flight.
    await act(async () => {
      const cache = {
        mixed: [result.current.tasks.data?.[0], created],
        refetched: [created],
        empty: [],
      };

      client.setQueryData(["tasks"], cache[state]);
      snapshots.length = 0;

      for (const resolve of resolvers) resolve();
    });

    await waitFor(() => expect(result.current.create.isSuccess).toBe(true));
    expect(result.current.tasks.data?.map((task) => task.id)).toEqual(["task-1"]);

    if (state === "mixed") expect(taskRowKey(created)).toMatch(/^optimistic-/);
    expect(snapshots.every((ids) => ids.includes(created.id))).toBe(true);
    expect(snapshots.filter((ids) => new Set(ids).size !== ids.length)).toEqual([]);
  },
);
