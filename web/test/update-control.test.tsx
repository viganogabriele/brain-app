import type { UpdateStatus } from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  UpdateControl,
  formatRevision,
  outcomeLabel,
} from "../src/components/shell/update-control.tsx";
import { PrivateModeProvider } from "../src/lib/private-mode.tsx";
import { ApiProvider } from "../src/lib/queries.ts";

afterEach(cleanup);

const baseStatus: UpdateStatus = {
  configured: true,
  canRequest: true,
  state: "idle",
  runningRevision: "cffce9e1234567890abcdef1234567890abcdef1",
  targetRevision: null,
  releaseBranch: "main",
  lastCheckedAt: "2026-12-20T21:00:00.000Z",
  lastOutcome: "up-to-date",
  lastOutcomeAt: "2026-12-20T21:00:05.000Z",
  lastMessage: "Already on latest CI-passing commit.",
  pendingRequest: null,
  statusError: null,
};

function renderControl(fetcher: typeof fetch) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={client}>
      <PrivateModeProvider>
        <ApiProvider fetch={fetcher}>
          <UpdateControl />
        </ApiProvider>
      </PrivateModeProvider>
    </QueryClientProvider>,
  );
}

describe("update control", () => {
  it("formats revisions and outcomes", () => {
    expect(formatRevision(null)).toBe("Unknown");
    expect(formatRevision("cffce9e1234567890abcdef")).toBe("cffce9e");
    expect(formatRevision("v1.2.3")).toBe("v1.2.3");
    expect(outcomeLabel(null)).toBe("No checks yet");
    expect(outcomeLabel("up-to-date")).toBe("Up to date");
    expect(outcomeLabel("rolled-back")).toBe("Rolled back");
  });

  it("stays hidden when the host updater is not configured", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({
        ...baseStatus,
        configured: false,
        canRequest: false,
        state: "unconfigured",
      }),
    );

    const view = renderControl(fetcher);
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith("/api/update", undefined));
    expect(view.container.textContent).toBe("");
  });

  it("shows revision, last check, last outcome, and requests an update check", async () => {
    const requestedStatus: UpdateStatus = {
      ...baseStatus,
      state: "requested",
      pendingRequest: {
        requestId: "550e8400-e29b-41d4-a716-446655440000",
        requestedAt: "2026-12-20T21:45:00.000Z",
      },
    };

    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      if (input === "/api/update/request" && init?.method === "POST") {
        return Response.json(
          {
            outcome: "queued",
            coalesced: false,
            requestId: "550e8400-e29b-41d4-a716-446655440000",
            requestedAt: "2026-12-20T21:45:00.000Z",
            status: requestedStatus,
          },
          { status: 202 },
        );
      }

      return Response.json(baseStatus);
    });

    renderControl(fetcher);

    const trigger = await screen.findByRole("button", { name: /Deployment status: cffce9e/ });
    fireEvent.click(trigger);

    expect(await screen.findByText("Deployment status")).toBeTruthy();
    expect(screen.getByText("Up to date")).toBeTruthy();
    expect(screen.getByText("main")).toBeTruthy();
    expect(screen.getByText("Already on latest CI-passing commit.")).toBeTruthy();

    const button = screen.getByRole("button", { name: "Update now" });
    expect(button.hasAttribute("disabled")).toBe(false);
    fireEvent.click(button);

    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith(
        "/api/update/request",
        expect.objectContaining({ method: "POST", body: "{}" }),
      ),
    );

    expect(await screen.findByText("Update check requested.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Update requested" }).hasAttribute("disabled")).toBe(
      true,
    );
  });

  it("disables Update now when authentication is not configured", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({
        ...baseStatus,
        canRequest: false,
      }),
    );

    renderControl(fetcher);
    fireEvent.click(await screen.findByRole("button", { name: /Deployment status/ }));
    expect(
      await screen.findByText("Sign-in must be configured before requesting updates."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Update now" }).hasAttribute("disabled")).toBe(true);
  });

  it("surfaces failed status errors and request failures accessibly", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      if (input === "/api/update/request" && init?.method === "POST") {
        return Response.json(
          { error: { code: "unavailable", message: "Could not write update request" } },
          { status: 503 },
        );
      }

      return Response.json({
        ...baseStatus,
        state: "error",
        lastOutcome: "failed",
        statusError: "Updater status file is invalid",
      });
    });

    renderControl(fetcher);
    fireEvent.click(await screen.findByRole("button", { name: /Update status error/ }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Updater status file is invalid")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Update now" }));
    expect(await screen.findByText("Could not write update request")).toBeTruthy();
  });
});
