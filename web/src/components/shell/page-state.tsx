import { CloudOff, FileQuestion, RefreshCw, ServerCrash, WifiOff } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { ApiRequestError } from "../../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { EmptyState } from "../ui/empty-state.tsx";

/* ---- errors -------------------------------------------------------------------------------------- */

export type LoadErrorKind = "offline" | "unreachable" | "server" | "not-found";

export interface LoadErrorInfo {
  kind: LoadErrorKind;
  title: string;
  description: string;
}

/** What went wrong, in the owner's words: the device, the server, or the request. */
export function describeLoadError(error: Error, online: boolean): LoadErrorInfo {
  if (!online)
    return {
      kind: "offline",
      title: "You are offline",
      description:
        "This device has no connection. The page comes back on its own once it reconnects.",
    };

  if (error instanceof ApiRequestError) {
    if (error.status === 404)
      return {
        kind: "not-found",
        title: "Not found",
        description: "It may have been moved, renamed or marked private.",
      };

    if (error.status === 502 || error.status === 503 || error.status === 504)
      return {
        kind: "unreachable",
        title: "brain is not answering",
        description:
          "The server behind the proxy is down or restarting. Retrying on its own every few seconds.",
      };

    return {
      kind: "server",
      title: "The server could not answer",
      description: `${error.message} (HTTP ${error.status}). Your files are untouched; try again, and check the server log if it persists.`,
    };
  }

  return {
    kind: "unreachable",
    title: "brain is not answering",
    description:
      "The server could not be reached. It may be restarting; retrying on its own every few seconds.",
  };
}

const ICONS = {
  offline: WifiOff,
  unreachable: CloudOff,
  server: ServerCrash,
  "not-found": FileQuestion,
} as const;

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);

    window.addEventListener("online", update);
    window.addEventListener("offline", update);

    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return online;
}

const AUTO_RETRY_MS = 8000;

/**
 * A failed load: what happened, and a Retry. Connection problems retry by themselves (when the device comes
 * back online, and every few seconds while the server is unreachable).
 */
export function LoadError({
  error,
  retry,
  action,
}: {
  error: Error;
  retry: () => void;
  action?: ReactNode;
}) {
  const online = useOnline();
  const info = describeLoadError(error, online);
  const automatic = info.kind === "offline" || info.kind === "unreachable";

  useEffect(() => {
    const back = () => {
      if (automatic) retry();
    };

    window.addEventListener("online", back);

    const timer =
      automatic && info.kind === "unreachable"
        ? window.setInterval(retry, AUTO_RETRY_MS)
        : undefined;

    return () => {
      window.removeEventListener("online", back);
      window.clearInterval(timer);
    };
  }, [automatic, info.kind, retry]);

  return (
    <div role="alert" className="page-content" data-load-error={info.kind}>
      <EmptyState
        icon={ICONS[info.kind]}
        title={info.title}
        description={info.description}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {info.kind !== "not-found" && (
              <Button type="button" variant="outline" onClick={retry}>
                <RefreshCw /> Retry now
              </Button>
            )}
            {action}
          </div>
        }
      />
    </div>
  );
}

/* ---- skeletons ----------------------------------------------------------------------------------- */

export type PageLayout = "dashboard" | "list" | "item" | "page";

export function layoutFor(pathname: string): PageLayout {
  if (pathname === "/" || pathname.startsWith("/d/")) return "dashboard";

  if (pathname.startsWith("/items/")) return "item";

  if (
    [
      "/tasks",
      "/issues",
      "/delegations",
      "/today",
      "/documents",
      "/notes",
      "/problems",
      "/browse",
    ].includes(pathname) ||
    pathname.startsWith("/c/")
  )
    return "list";

  return "page";
}

const DASHBOARD_CELLS = [
  { id: "a", size: "l", height: 2 },
  { id: "b", size: "l", height: 2 },
  { id: "c", size: "m", height: 1 },
  { id: "d", size: "m", height: 1 },
  { id: "e", size: "m", height: 1 },
] as const;

const LIST_ROWS = ["a", "b", "c", "d", "e", "f"] as const;

/** A placeholder with the outline of the page that is loading, so nothing jumps when it arrives. */
export function PageSkeleton({ layout }: { layout: PageLayout }) {
  if (layout === "dashboard")
    return (
      <div className="page-content" role="status" aria-label="Loading dashboard">
        <div className="flex flex-col gap-4 py-4">
          <span className="widget-shimmer h-4 w-56 rounded-full" />
          <span className="widget-shimmer h-14 w-full max-w-xl rounded-2xl" />
          <span className="widget-shimmer h-8 w-72 rounded-full" />
        </div>
        <div className="dash-grid">
          {DASHBOARD_CELLS.map((cell) => (
            <div
              key={cell.id}
              className="dash-cell"
              data-size={cell.size}
              data-height={cell.height}
            >
              <div className="widget-shimmer h-full rounded-3xl" />
            </div>
          ))}
        </div>
      </div>
    );

  if (layout === "item")
    return (
      <div className="page-content" role="status" aria-label="Loading page">
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="flex flex-col gap-4 lg:col-span-2">
            <span className="widget-shimmer h-6 w-28 rounded-full" />
            <span className="widget-shimmer h-12 w-3/4 rounded-2xl" />
            <span className="widget-shimmer h-10 w-64 rounded-full" />
            <span className="widget-shimmer h-72 w-full rounded-3xl" />
          </div>
          <span className="widget-shimmer h-96 w-full rounded-3xl" />
        </div>
      </div>
    );

  return (
    <div className="page-content" role="status" aria-label="Loading page">
      <div className="flex flex-col gap-4 py-2">
        <span className="widget-shimmer h-4 w-32 rounded-full" />
        <span className="widget-shimmer h-12 w-64 rounded-2xl" />
        <span className="widget-shimmer h-10 w-full max-w-xl rounded-full" />
      </div>
      {layout === "list" && (
        <div className="mt-6 flex flex-col gap-3">
          {LIST_ROWS.map((row) => (
            <span key={row} className="widget-shimmer h-14 w-full rounded-2xl" />
          ))}
        </div>
      )}
    </div>
  );
}
