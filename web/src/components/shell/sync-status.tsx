import type { SyncStatus } from "@brain/shared";

const words = {
  idle: "synced",
  local: "local only",
  syncing: "syncing",
  conflict: "conflict",
  error: "error",
};

const dots = {
  idle: "bg-primary",
  local: "bg-muted-foreground",
  syncing: "bg-warning",
  conflict: "bg-destructive",
  error: "bg-destructive",
};

export function SyncIndicator({ sync }: { sync: SyncStatus }) {
  if (sync.state === "local" || sync.state === "idle") return null;

  return (
    <div
      role="status"
      className="flex items-center gap-2 whitespace-nowrap rounded-full bg-card px-3 py-2 text-xs text-subtle-foreground"
    >
      <span className={`size-2 rounded-full ${dots[sync.state]}`} />
      {words[sync.state]}
    </div>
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
