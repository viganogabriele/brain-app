import type { SyncStatus } from "@brain/shared";

export interface SyncStatusSource {
  get(): SyncStatus;
}

export function visibleSyncStatus(
  status: SyncStatus,
  isPrivatePath: (path: string) => boolean,
  includePrivate: boolean,
): SyncStatus {
  if (includePrivate) return status;

  return {
    ...status,
    conflictFiles: status.conflictFiles.filter((path) => !isPrivatePath(path)),
    message: status.message ? (status.state === "conflict" ? "Sync conflict" : "Sync error") : null,
  };
}

export function localSyncStatus(hasRemote: boolean): SyncStatusSource {
  return {
    get: () => ({
      state: hasRemote ? "idle" : "local",
      remote: hasRemote,
      lastPullAt: null,
      lastPushAt: null,
      ahead: 0,
      conflictFiles: [],
      message: null,
    }),
  };
}
