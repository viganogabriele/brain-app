import type { SyncStatus } from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { SyncIndicator, sinceLabel } from "../src/components/shell/sync-status.tsx";
import { PrivateModeProvider } from "../src/lib/private-mode.tsx";
import { ApiProvider } from "../src/lib/queries.ts";

afterEach(cleanup);

const failed: SyncStatus = {
  state: "error",
  remote: true,
  lastPullAt: "2026-12-12T10:00:00.000Z",
  lastPushAt: null,
  ahead: 2,
  conflictFiles: [],
  message: "ssh: connect to host github.com port 22: Network is unreachable",
};

describe("sync status", () => {
  it("formats how long ago a step happened", () => {
    const now = Date.parse("2026-12-12T12:00:00.000Z");

    expect(sinceLabel(null, now)).toBe("never");
    expect(sinceLabel("2026-12-12T11:59:40.000Z", now)).toBe("just now");
    expect(sinceLabel("2026-12-12T11:56:00.000Z", now)).toBe("4 min ago");
    expect(sinceLabel("2026-12-12T09:00:00.000Z", now)).toBe("3 h ago");
  });

  it("shows the failure with its reason and retries on request", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ ...failed, state: "idle", ahead: 0, message: null }),
    );

    render(
      <QueryClientProvider client={new QueryClient()}>
        <PrivateModeProvider>
          <ApiProvider fetch={fetcher}>
            <SyncIndicator sync={failed} />
          </ApiProvider>
        </PrivateModeProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Sync failed/ }));
    expect(await screen.findByText(/Network is unreachable/)).toBeTruthy();
    expect(screen.getByText("2 commits")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith(
        "/api/sync/retry",
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });

  it("stays out of the way without a remote", () => {
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <PrivateModeProvider>
          <SyncIndicator sync={{ ...failed, remote: false, state: "local" }} />
        </PrivateModeProvider>
      </QueryClientProvider>,
    );

    expect(view.container.textContent).toBe("");
  });
});
