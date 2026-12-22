import { MCP_TOKEN_PREFIX, type McpTokenSummary } from "@brain/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { McpAccessPage } from "../src/components/mcp/mcp-access-page.tsx";
import { PrivateModeProvider } from "../src/lib/private-mode.tsx";
import { ApiProvider } from "../src/lib/queries.ts";
import { chooseOption } from "./choose-option.ts";

afterEach(cleanup);

function renderPage(fetcher: typeof fetch) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const router = createRouter({
    routeTree: createRootRoute({ component: McpAccessPage }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });

  return render(
    <QueryClientProvider client={client}>
      <PrivateModeProvider>
        <ApiProvider fetch={fetcher}>
          <RouterProvider router={router} />
        </ApiProvider>
      </PrivateModeProvider>
    </QueryClientProvider>,
  );
}

describe("MCP access page", () => {
  it("creates a token, displays the secret once, and lets the owner revoke and delete it", async () => {
    const secret = `${MCP_TOKEN_PREFIX}1234567890abcdefghijklmnopqrstuvwxyzABCD`;
    let tokens: McpTokenSummary[] = [];

    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;

      if (url === "/api/mcp-tokens" && (!init?.method || init.method === "GET")) {
        return Response.json(tokens);
      }

      if (url === "/api/mcp-tokens" && init?.method === "POST") {
        const record: McpTokenSummary = {
          id: "tok-1",
          name: "Claude Code laptop",
          prefix: secret.slice(0, MCP_TOKEN_PREFIX.length + 6),
          allowPrivate: true,
          readOnly: true,
          createdAt: "2026-12-20T20:00:00.000Z",
          lastUsedAt: null,
          expiresAt: "2027-03-20T20:00:00.000Z",
          revokedAt: null,
        };

        tokens = [record];

        return Response.json({ token: secret, record }, { status: 201 });
      }

      if (url === "/api/mcp-tokens/tok-1/revoke" && init?.method === "POST") {
        tokens = tokens.map((entry) =>
          entry.id === "tok-1" ? { ...entry, revokedAt: "2026-12-20T21:00:00.000Z" } : entry,
        );

        return Response.json({ ok: true });
      }

      if (url === "/api/mcp-tokens/tok-1/delete" && init?.method === "POST") {
        tokens = tokens.filter((entry) => entry.id !== "tok-1");

        return Response.json({ ok: true });
      }

      return Response.json({ error: { code: "not-found", message: "Not found" } }, { status: 404 });
    });

    renderPage(fetcher);

    expect(await screen.findByText("No access keys yet")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Claude Code laptop" },
    });
    await chooseOption("Expires", "In 90 days");
    fireEvent.click(screen.getByRole("switch", { name: "Allow private items" }));
    fireEvent.click(screen.getByRole("switch", { name: "Read only" }));
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));

    expect(await screen.findByText("Copy your new key now")).toBeTruthy();
    const sent = fetcher.mock.calls.find(([, init]) => init?.method === "POST")?.[1]?.body;
    expect(sent).toBe(
      JSON.stringify({
        name: "Claude Code laptop",
        allowPrivate: true,
        readOnly: true,
        expiresInDays: 90,
      }),
    );
    expect(screen.getByText(secret)).toBeTruthy();
    expect(screen.getByText(/\$\{BRAIN_MCP_TOKEN\}/)).toBeTruthy();
    expect(await screen.findByText("Private items")).toBeTruthy();
    expect(screen.getByText("Read only", { selector: "[data-slot=badge]" })).toBeTruthy();

    // Dismissing removes the one-time secret banner.
    fireEvent.click(screen.getByRole("button", { name: "Hide the key" }));
    await waitFor(() => expect(screen.queryByText(secret)).toBeNull());

    // Revoke token via confirmation dialog.
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    const confirmButtons = await screen.findAllByRole("button", { name: "Revoke" });
    const confirmRevoke = confirmButtons.at(-1);

    if (!confirmRevoke) throw new Error("Expected Revoke confirmation button");
    fireEvent.click(confirmRevoke);

    expect(await screen.findByText("Revoked")).toBeTruthy();

    // Delete token via confirmation dialog.
    fireEvent.click(screen.getByRole("button", { name: "Delete Claude Code laptop" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));

    expect(await screen.findByText("No access keys yet")).toBeTruthy();
  });
});
