import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { PrivateModeProvider, usePrivateMode } from "../src/lib/private-mode.tsx";
import { queryKeys } from "../src/lib/queries.ts";
import { useSSE, type EventSourceFactory } from "../src/lib/sse.ts";
import type { SessionInfo } from "@brain/shared";

import { FakeEventSource, metaFixture } from "./fixtures.ts";

afterEach(cleanup);

const signedIn = async () => ({ mode: "oidc" as const, user: null, expiresAt: null });

function Listener({
  factory,
  checkSession = signedIn,
}: {
  factory: EventSourceFactory;
  checkSession?: () => Promise<SessionInfo | null>;
}) {
  useSSE(factory, checkSession);
  const { isPrivate, setPrivate } = usePrivateMode();

  return (
    <button type="button" onClick={() => setPrivate(!isPrivate)}>
      Private
    </button>
  );
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(queryKeys.meta(false), metaFixture);
  const sources: FakeEventSource[] = [];

  const factory: EventSourceFactory = (url) => {
    const source = new FakeEventSource(url);
    sources.push(source);

    return source;
  };

  const invalidate = vi.spyOn(client, "invalidateQueries");

  const view = render(
    <QueryClientProvider client={client}>
      <PrivateModeProvider>
        <Listener factory={factory} />
      </PrivateModeProvider>
    </QueryClientProvider>,
  );

  const source = sources[0];

  if (!source) {
    throw new Error("Stream did not connect");
  }

  return { client, sources, source, invalidate, ...view };
}

describe("SSE", () => {
  it("invalidates all queries on index and remembers its version for hello", () => {
    const { source, invalidate } = setup();
    act(() =>
      source.emit(
        "index",
        JSON.stringify({ type: "index", version: 5, changed: ["notes/garden-plan.md"] }),
      ),
    );
    expect(invalidate).toHaveBeenCalledTimes(1);
    act(() => source.emit("hello", JSON.stringify({ type: "hello", version: 5 })));
    // A reconnect refreshes tasks, issues, study and the cockpit files, which the index version does not cover.
    expect(invalidate).toHaveBeenCalledTimes(5);
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ["study"] }));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ["cockpit"] }));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ["issues"] }));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ["tasks"] }));
    act(() => source.emit("hello", JSON.stringify({ type: "hello", version: 6 })));
    expect(invalidate).toHaveBeenCalledTimes(10);
  });

  it("compares the initial hello with the meta version", () => {
    const { source, invalidate } = setup();
    act(() => source.emit("hello", JSON.stringify({ type: "hello", version: 4 })));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ["tasks"] }));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ["issues"] }));
    act(() => source.emit("hello", JSON.stringify({ type: "hello", version: 7 })));
    expect(invalidate).toHaveBeenCalledTimes(9);
  });

  it("invalidates issues on an issues event", () => {
    const { source, invalidate } = setup();
    act(() => source.emit("issues", JSON.stringify({ type: "issues" })));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["issues"] });
  });

  it("does not refetch on the first hello what was loaded alongside the stream, but does on a reconnect", () => {
    const { source, client } = setup();
    client.setQueryData(["tasks"], []);
    act(() => source.emit("hello", JSON.stringify({ type: "hello", version: 4 })));
    expect(client.getQueryState(["tasks"])?.isInvalidated).toBe(false);
    act(() => source.emit("hello", JSON.stringify({ type: "hello", version: 4 })));
    expect(client.getQueryState(["tasks"])?.isInvalidated).toBe(true);
  });

  it("opens a new stream after the browser gave up on one, once the session is confirmed", async () => {
    vi.useFakeTimers();

    try {
      const { sources, source } = setup();
      act(() => source.refuse());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(source.closed).toBe(true);
      expect(sources).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not cancel and repeat a first fetch still in flight when the stream says hello", async () => {
    const { source, client } = setup();
    let calls = 0;
    void client.fetchQuery({
      queryKey: ["tasks"],
      queryFn: async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));

        return [];
      },
    });
    act(() => source.emit("hello", JSON.stringify({ type: "hello", version: 4 })));
    await waitFor(() => expect(client.getQueryState(["tasks"])?.status).toBe("success"));
    expect(calls).toBe(1);
  });

  it("refreshes the cockpit files when one changes", () => {
    const { source, invalidate } = setup();
    act(() => source.emit("cockpit", JSON.stringify({ type: "cockpit" })));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["cockpit"] });
  });

  it("updates meta sync without invalidating", () => {
    const { source, client, invalidate } = setup();

    const sync = {
      ...metaFixture.sync,
      state: "conflict",
      conflictFiles: ["notes/garden-plan.md"],
    };

    act(() => source.emit("sync", JSON.stringify({ type: "sync", sync })));
    expect(client.getQueryData(queryKeys.meta(false))).toEqual({ ...metaFixture, sync });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("reconnects on private mode changes and closes on unmount", async () => {
    const { source, sources, unmount } = setup();
    expect(source.url).toBe("/api/events");
    fireEvent.click(screen.getByRole("button", { name: "Private" }));
    await waitFor(() => expect(source.closed).toBe(true));
    expect(sources[1]?.url).toBe("/api/events?private=1");
    fireEvent.click(screen.getByRole("button", { name: "Private" }));
    await waitFor(() => expect(sources[1]?.closed).toBe(true));
    expect(sources[2]?.url).toBe("/api/events");
    unmount();
    expect(sources[2]?.closed).toBe(true);
  });

  it("ignores malformed payloads and unrelated event types", () => {
    const { source, invalidate } = setup();
    act(() => {
      source.emit("index", "broken JSON");
      source.emit("index", JSON.stringify({ type: "index", version: "wrong", changed: [] }));
      source.emit(
        "run-text",
        JSON.stringify({ type: "run-text", runId: "r", threadId: "t", text: "draft" }),
      );
    });
    expect(invalidate).not.toHaveBeenCalled();
  });
});
