// First: libraries imported below add <style> elements as they load, and need the CSP nonce.
import { stylesCarryNonce } from "./lib/csp-nonce.ts";
import { ApiRequestError } from "./lib/api.ts";
import "./index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider, useLocation } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { PageSkeleton, layoutFor } from "./components/shell/page-state.tsx";
import { Toaster } from "./components/ui/sonner.tsx";
import { applyStoredTheme } from "./lib/cockpit.tsx";
import { registerServiceWorker } from "./lib/pwa.ts";
import { routeTree } from "./routeTree.gen.ts";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Number.POSITIVE_INFINITY,
      // A second component asking for a query that just failed (the breadcrumb and the page both read an
      // item) must not send the request again; error states offer Retry and retry on reconnection.
      retryOnMount: false,
      retry: (failures, error) =>
        failures < 1 &&
        !(
          error instanceof ApiRequestError &&
          (error.status < 500 || error.code === "invalid_response")
        ),
    },
  },
});

const router = createRouter({
  routeTree,
  context: { queryClient },
  // Load a page's code when a link is hovered or focused, so the click does not wait for it.
  defaultPreload: "intent",
  defaultPreloadDelay: 40,
  defaultPendingMs: 180,
  defaultPendingMinMs: 120,
  defaultPendingComponent: PendingPage,
});

function PendingPage() {
  const pathname = useLocation({ select: (location) => location.pathname });

  return <PageSkeleton layout={layoutFor(pathname)} />;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

applyStoredTheme();

document.documentElement.dataset.cspNonce = String(stylesCarryNonce);

const root = document.getElementById("root");

if (root) {
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toaster position="bottom-center" />
      </QueryClientProvider>
    </StrictMode>,
  );
}

void registerServiceWorker();
