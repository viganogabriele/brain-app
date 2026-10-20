import type { SyncStatus } from "@brain/shared";

export interface SyncStatusSource {
  get(): SyncStatus;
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
