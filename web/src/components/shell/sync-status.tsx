import { SyncStatusSchema, type Meta, type SyncStatus } from "@brain/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Cloud, CloudAlert, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { usePrivateMode } from "../../lib/private-mode.tsx";
import { queryKeys, useApiClient } from "../../lib/queries.ts";
import { Button } from "../ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";

const words = {
  idle: "Synced",
  local: "Local only",
  syncing: "Syncing…",
  conflict: "Sync conflict",
  error: "Sync failed",
};

/** "just now", "4 min ago", "3 h ago", or a date: how long since a sync step, for the status popover. */
export function sinceLabel(iso: string | null, now: number): string {
  if (!iso) return "never";

  const minutes = Math.round((now - Date.parse(iso)) / 60_000);

  if (minutes < 1) return "just now";

  if (minutes < 60) return `${minutes} min ago`;

  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;

  return new Date(iso).toLocaleDateString("en-GB");
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);

    return () => window.clearInterval(timer);
  }, [intervalMs]);

  return now;
}

/**
 * The vault's sync with its git remote: a quiet word in the sidebar, and on click the last pull and push,
 * the commits waiting to be pushed, the reason of a failure and Retry. Hidden when there is no remote.
 */
export function SyncIndicator({ sync, compact }: { sync: SyncStatus; compact?: boolean }) {
  const api = useApiClient();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();
  const now = useNow(30_000);

  const retry = useMutation({
    mutationFn: () => api.post("/api/sync/retry", {}, SyncStatusSchema),
    onSuccess: (next) =>
      client.setQueryData<Meta>(queryKeys.meta(isPrivate), (meta) =>
        meta ? { ...meta, sync: next } : meta,
      ),
  });

  if (!sync.remote || sync.state === "local") return null;

  const failing = sync.state === "error" || sync.state === "conflict";
  const pending = sync.ahead > 0 && sync.state === "idle";

  const label =
    failing || sync.state === "syncing"
      ? words[sync.state]
      : pending
        ? `${sync.ahead} to push`
        : `${words.idle} ${sinceLabel(sync.lastPullAt, now)}`;

  const tone = failing ? "danger" : sync.state === "syncing" || pending ? "busy" : "ok";

  return (
    <Popover>
      <PopoverTrigger asChild>
        {compact ? (
          <button
            type="button"
            data-sync-state={sync.state}
            aria-label={label}
            data-tip={label}
            className="foot-button"
          >
            {failing ? (
              <CloudAlert aria-hidden="true" className="text-destructive" />
            ) : sync.state === "syncing" ? (
              <RefreshCw aria-hidden="true" className="animate-spin" />
            ) : (
              <Cloud aria-hidden="true" />
            )}
            {tone !== "ok" && <span aria-hidden="true" className="foot-dot" data-sync-dot={tone} />}
          </button>
        ) : (
          <button
            type="button"
            data-sync-state={sync.state}
            className="flex min-h-8 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-xs text-subtle-foreground transition-colors hover:text-foreground"
          >
            <span aria-hidden="true" data-sync-dot={tone} className="size-2 rounded-full" />
            {label}
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start">
        <div role="status" className="flex flex-col gap-3 text-sm wrap-anywhere">
          <p className="font-medium">{words[sync.state]}</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            <dt className="text-muted-foreground">Last pull</dt>
            <dd>{sinceLabel(sync.lastPullAt, now)}</dd>
            <dt className="text-muted-foreground">Last push</dt>
            <dd>{sinceLabel(sync.lastPushAt, now)}</dd>
            <dt className="text-muted-foreground">Waiting to push</dt>
            <dd>{sync.ahead === 1 ? "1 commit" : `${sync.ahead} commits`}</dd>
          </dl>
          {sync.message && (
            <p className="rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {sync.message}
            </p>
          )}
          {retry.error && <p className="text-xs text-destructive">{retry.error.message}</p>}
          <Button
            variant="outline"
            size="sm"
            disabled={retry.isPending || sync.state === "syncing"}
            onClick={() => retry.mutate()}
          >
            <RefreshCw /> {retry.isPending ? "Syncing…" : "Retry now"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function ConflictBanner({ sync }: { sync: SyncStatus }) {
  if (sync.state !== "conflict") {
    return null;
  }

  return (
    <div
      role="alert"
      className="mx-4 mb-3 shrink-0 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
    >
      <p>Sync conflict. Resolve these files to resume writing:</p>
      <ul className="mt-1 font-mono">
        {sync.conflictFiles.map((path) => (
          <li key={path} className="break-all">
            {path}
          </li>
        ))}
      </ul>
    </div>
  );
}
