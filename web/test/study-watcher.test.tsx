import type { StudyState } from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { StudyWatcher } from "../src/components/shell/study-watcher.tsx";
import { PrivateModeProvider } from "../src/lib/private-mode.tsx";
import { ApiProvider } from "../src/lib/queries.ts";

afterEach(() => {
  vi.useRealTimers();
});

const MINUTE = 60_000;

it("records a finished round again when the network was not back yet", async () => {
  vi.useFakeTimers();
  const started = Date.now() - 26 * MINUTE;

  const state: StudyState = {
    today: "2026-03-05",
    subjects: [],
    sessions: [],
    goals: { dailyMinutes: 0, weeklyMinutes: 0 },
    clock: {
      version: 3,
      timer: {
        mode: "pomodoro",
        subjectId: null,
        phase: "focus",
        focusMinutes: 25,
        breakMinutes: 5,
        runningSince: started,
        elapsedMs: 0,
        startedAt: started,
        rounds: 0,
      },
    },
  };

  const writes: string[] = [];

  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method !== "POST") return Response.json(state);
    writes.push(z.string().parse(init.body));

    if (writes.length === 1) throw new TypeError("Failed to fetch");

    return Response.json({ version: 4, timer: null });
  });

  const router = createRouter({
    routeTree: createRootRoute({ component: StudyWatcher }),
    history: createMemoryHistory(),
  });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <PrivateModeProvider>
        <ApiProvider fetch={fetcher}>
          <RouterProvider router={router} />
        </ApiProvider>
      </PrivateModeProvider>
    </QueryClientProvider>,
  );

  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(writes).toHaveLength(1);

  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(writes.length).toBeGreaterThan(1);
  expect(JSON.parse(writes[1] ?? "")).toMatchObject({ baseVersion: 3, log: { minutes: 25 } });
});
