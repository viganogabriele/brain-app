import {
  UpdateRequestResultSchema,
  UpdateStatusSchema,
  type UpdateRequestOutcome,
  type UpdateStatus,
  type UpdaterOutcome,
} from "@brain/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpCircle, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { useApiClient } from "../../lib/queries.ts";
import { Button } from "../ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { sinceLabel } from "./sync-status.tsx";

const HEX_SHA_PATTERN = /^[0-9a-f]{12,64}$/i;

const OUTCOME_LABELS: Record<UpdaterOutcome, string> = {
  "up-to-date": "Up to date",
  updated: "Updated",
  skipped: "Skipped",
  failed: "Failed",
  "rolled-back": "Rolled back",
};

const REQUEST_FEEDBACK: Record<UpdateRequestOutcome, string> = {
  queued: "Update check requested.",
  coalesced: "An update check is already queued.",
  "in-progress": "An update check is already running.",
};

export function formatRevision(revision: string | null): string {
  if (!revision) return "Unknown";

  return HEX_SHA_PATTERN.test(revision) ? revision.slice(0, 7) : revision;
}

export function outcomeLabel(outcome: UpdaterOutcome | null): string {
  return outcome ? OUTCOME_LABELS[outcome] : "No checks yet";
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);

    return () => window.clearInterval(timer);
  }, [intervalMs]);

  return now;
}

function dotTone(status: UpdateStatus): "ok" | "busy" | "danger" {
  if (
    status.state === "error" ||
    status.lastOutcome === "failed" ||
    status.lastOutcome === "rolled-back"
  ) {
    return "danger";
  }

  if (
    status.state === "requested" ||
    status.state === "checking" ||
    status.state === "updating" ||
    status.lastOutcome === "skipped"
  ) {
    return "busy";
  }

  return "ok";
}

function triggerLabel(status: UpdateStatus): string {
  if (status.state === "updating") return "Updating…";

  if (status.state === "checking") return "Checking updates…";

  if (status.state === "requested") return "Update requested";

  if (status.state === "error") return "Update status error";

  if (status.lastOutcome === "failed") return "Update failed";

  if (status.lastOutcome === "rolled-back") return "Update rolled back";

  return status.runningRevision ? formatRevision(status.runningRevision) : "Updates";
}

function headingFor(status: UpdateStatus): string {
  if (status.state === "updating") return "Installing update…";

  if (status.state === "checking") return "Checking for updates…";

  if (status.state === "requested") return "Update check requested";

  if (status.state === "error") return "Updater status unavailable";

  return "Deployment status";
}

function actionLabel(status: UpdateStatus, submitting: boolean): string {
  if (submitting) return "Requesting…";

  if (status.state === "updating") return "Updating…";

  if (status.state === "checking") return "Checking…";

  if (status.state === "requested") return "Update requested";

  return "Update now";
}

/**
 * Deployment status and opt-in "Update now" control for the signed-in owner.
 * Renders nothing when the instance has no host updater configured.
 */
export function UpdateControl({
  enabled = true,
  compact,
}: {
  enabled?: boolean;
  /** An icon that appears only while there is something to update or to fix. */
  compact?: boolean;
}) {
  const api = useApiClient();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const now = useNow(30_000);

  const query = useQuery({
    queryKey: ["update"],
    enabled,
    queryFn: () => api.get("/api/update", UpdateStatusSchema),
    staleTime: 30_000,
    retry: false,
    refetchInterval: (current) => {
      const state = current.state.data?.state;

      if (open || state === "requested" || state === "checking" || state === "updating") {
        return 5_000;
      }

      return 60_000;
    },
  });

  const requestUpdate = useMutation({
    mutationFn: () => api.post("/api/update/request", {}, UpdateRequestResultSchema),
    onSuccess: (result) => {
      client.setQueryData<UpdateStatus>(["update"], result.status);
    },
  });

  const status = query.data;

  if (!status?.configured) return null;

  const active =
    status.state === "requested" || status.state === "checking" || status.state === "updating";

  const busy =
    requestUpdate.isPending || status.state === "checking" || status.state === "updating";

  const disabled = requestUpdate.isPending || !status.canRequest || active;

  const updateAvailable =
    status.targetRevision !== null && status.targetRevision !== status.runningRevision;

  const failedOutcome = status.lastOutcome === "failed" || status.lastOutcome === "rolled-back";

  if (compact && !open && !active && !updateAvailable && dotTone(status) === "ok") return null;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);

        if (next) void query.refetch();
      }}
    >
      <PopoverTrigger asChild>
        {compact ? (
          <button
            type="button"
            data-update-state={status.state}
            aria-label={`Deployment status: ${triggerLabel(status)}`}
            data-tip={`Update: ${triggerLabel(status)}`}
            className="foot-button"
          >
            <ArrowUpCircle aria-hidden="true" />
            <span aria-hidden="true" className="foot-dot" data-sync-dot={dotTone(status)} />
          </button>
        ) : (
          <button
            type="button"
            data-update-state={status.state}
            aria-label={`Deployment status: ${triggerLabel(status)}`}
            className="flex min-h-8 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-xs text-subtle-foreground transition-colors hover:text-foreground"
          >
            <span
              aria-hidden="true"
              data-sync-dot={dotTone(status)}
              className="size-2 rounded-full"
            />
            {triggerLabel(status)}
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start">
        <div role="status" aria-live="polite" className="flex flex-col gap-3 text-sm wrap-anywhere">
          <p className="font-medium">{headingFor(status)}</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            <dt className="text-muted-foreground">Running version</dt>
            <dd className="font-mono" data-tip={status.runningRevision ?? undefined}>
              {formatRevision(status.runningRevision)}
            </dd>
            {status.releaseBranch && (
              <>
                <dt className="text-muted-foreground">Branch</dt>
                <dd className="font-mono">{status.releaseBranch}</dd>
              </>
            )}
            {updateAvailable && (
              <>
                <dt className="text-muted-foreground">Candidate</dt>
                <dd className="font-mono" data-tip={status.targetRevision ?? undefined}>
                  {formatRevision(status.targetRevision)}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">Last check</dt>
            <dd data-tip={status.lastCheckedAt ?? undefined}>
              {sinceLabel(status.lastCheckedAt, now)}
            </dd>
            <dt className="text-muted-foreground">Last result</dt>
            <dd>{outcomeLabel(status.lastOutcome)}</dd>
            {status.pendingRequest && (
              <>
                <dt className="text-muted-foreground">Requested</dt>
                <dd data-tip={status.pendingRequest.requestedAt}>
                  {sinceLabel(status.pendingRequest.requestedAt, now)}
                </dd>
              </>
            )}
          </dl>
          {status.statusError ? (
            <p
              role="alert"
              className="rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {status.statusError}
            </p>
          ) : (
            status.lastMessage && (
              <p
                className={
                  failedOutcome
                    ? "rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    : "rounded-2xl bg-raised px-3 py-2 text-xs text-muted-foreground"
                }
              >
                {status.lastMessage}
              </p>
            )
          )}
          {requestUpdate.error && (
            <p role="alert" className="text-xs text-destructive">
              {requestUpdate.error.message}
            </p>
          )}
          {!requestUpdate.error && requestUpdate.data && (
            <p className="text-xs text-muted-foreground">
              {REQUEST_FEEDBACK[requestUpdate.data.outcome]}
            </p>
          )}
          {!status.canRequest && (
            <p className="text-xs text-muted-foreground">
              Sign-in must be configured before requesting updates.
            </p>
          )}
          <Button
            variant={updateAvailable ? "default" : "outline"}
            size="sm"
            disabled={disabled}
            aria-busy={busy}
            onClick={() => requestUpdate.mutate()}
          >
            {busy ? <RefreshCw aria-hidden="true" /> : <ArrowUpCircle aria-hidden="true" />}
            {actionLabel(status, requestUpdate.isPending)}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
