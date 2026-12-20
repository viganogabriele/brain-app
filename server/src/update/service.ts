import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, open, stat, unlink } from "node:fs/promises";
import { join } from "node:path";

import {
  HostUpdaterStatusSchema,
  UPDATER_MAX_REQUEST_BYTES,
  UPDATER_MAX_STATUS_BYTES,
  UPDATER_REQUEST_FILENAME,
  UPDATER_SCHEMA_VERSION,
  UPDATER_STATUS_FILENAME,
  UpdateRequestMarkerSchema,
  type HostUpdaterStatus,
  type PendingUpdateRequest,
  type UpdateRequestMarker,
  type UpdateRequestResult,
  type UpdateStatus,
} from "@brain/shared";
import { z } from "zod";

import type { UpdaterConfig } from "../config.ts";

const ErrnoSchema = z.object({ code: z.string() });

type ReadResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "missing" }
  | { kind: "error"; publicMessage: string; reason: string };

async function readBoundedJson<T>(
  filePath: string,
  maxBytes: number,
  schema: z.ZodType<T>,
  label: string,
): Promise<ReadResult<T>> {
  let handle;

  try {
    handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    const parsedError = ErrnoSchema.safeParse(error);
    const code = parsedError.success ? parsedError.data.code : null;

    if (code === "ENOENT") return { kind: "missing" };

    if (code === "ELOOP") {
      return {
        kind: "error",
        publicMessage: `${label} must not be a symlink`,
        reason: "symlink",
      };
    }

    return {
      kind: "error",
      publicMessage: `${label} could not be read`,
      reason: code ?? "open-failed",
    };
  }

  try {
    const info = await handle.stat();

    if (!info.isFile()) {
      return {
        kind: "error",
        publicMessage: `${label} is not a regular file`,
        reason: "not-a-file",
      };
    }

    if (info.size > maxBytes) {
      return {
        kind: "error",
        publicMessage: `${label} exceeds size limit`,
        reason: "too-large",
      };
    }

    const buffer = Buffer.alloc(maxBytes + 1);
    let total = 0;

    while (total < buffer.length) {
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, total);

      if (bytesRead === 0) break;

      total += bytesRead;

      if (total > maxBytes) {
        return {
          kind: "error",
          publicMessage: `${label} exceeds size limit`,
          reason: "too-large",
        };
      }
    }

    const text = buffer.subarray(0, total).toString("utf8");
    let validated: ReturnType<typeof schema.safeParse>;

    try {
      validated = schema.safeParse(JSON.parse(text));
    } catch {
      return {
        kind: "error",
        publicMessage: `${label} is invalid`,
        reason: "invalid-json",
      };
    }

    if (!validated.success) {
      return {
        kind: "error",
        publicMessage: `${label} is invalid`,
        reason: "schema-mismatch",
      };
    }

    return { kind: "ok", data: validated.data };
  } catch (error) {
    const parsedError = ErrnoSchema.safeParse(error);

    return {
      kind: "error",
      publicMessage: `${label} could not be read`,
      reason: parsedError.success ? parsedError.data.code : "read-failed",
    };
  } finally {
    await handle.close().catch(() => {});
  }
}

export interface UpdateServiceDeps {
  updater: UpdaterConfig | null;
  revision: string | null;
  /** True only when owner authentication (OIDC or Tailscale) is active. */
  canRequest: boolean;
  now?: () => Date;
  randomId?: () => string;
  log?: (level: "warn" | "error", message: string, detail?: Record<string, string>) => void;
}

export type RequestUpdateOutcome =
  | { ok: true; result: UpdateRequestResult }
  | { ok: false; status: 403 | 503; code: "forbidden" | "unavailable"; message: string };

export interface UpdateService {
  getStatus(): Promise<UpdateStatus>;
  requestUpdate(): Promise<RequestUpdateOutcome>;
}

function defaultLog(
  level: "warn" | "error",
  message: string,
  detail?: Record<string, string>,
): void {
  const logger = level === "warn" ? console.warn : console.error;
  logger(JSON.stringify({ time: new Date().toISOString(), kind: "updater", message, ...detail }));
}

function toPending(marker: UpdateRequestMarker): PendingUpdateRequest {
  return { requestId: marker.requestId, requestedAt: marker.requestedAt };
}

async function ensureRequestDir(requestDir: string): Promise<boolean> {
  try {
    const info = await stat(requestDir);

    return info.isDirectory();
  } catch {
    return false;
  }
}

/**
 * Opt-in filesystem handshake between `brain-app` and a separately configured host updater.
 * Reads bounded, validated JSON from `UPDATER_STATUS_DIR/status.json` and writes at most one
 * parameterless, coalesced marker file to `UPDATER_REQUEST_DIR/request.json`. Never executes
 * commands or accesses a host service manager.
 */
export function createUpdateService(deps: UpdateServiceDeps): UpdateService {
  const now = deps.now ?? (() => new Date());
  const randomId = deps.randomId ?? randomUUID;
  const log = deps.log ?? defaultLog;
  let inFlight: Promise<RequestUpdateOutcome> | null = null;

  function unconfiguredStatus(): UpdateStatus {
    return {
      configured: false,
      canRequest: false,
      state: "unconfigured",
      runningRevision: deps.revision,
      targetRevision: null,
      releaseBranch: null,
      lastCheckedAt: null,
      lastOutcome: null,
      lastOutcomeAt: null,
      lastMessage: null,
      pendingRequest: null,
      statusError: null,
    };
  }

  function composeStatus(
    hostResult: ReadResult<HostUpdaterStatus>,
    pendingResult: ReadResult<UpdateRequestMarker>,
  ): UpdateStatus {
    const host = hostResult.kind === "ok" ? hostResult.data : null;
    const pending = pendingResult.kind === "ok" ? toPending(pendingResult.data) : null;

    let statusError: string | null = null;

    if (hostResult.kind === "error") {
      statusError = hostResult.publicMessage;
    } else if (pendingResult.kind === "error") {
      statusError = pendingResult.publicMessage;
    }

    let state: UpdateStatus["state"] = "idle";

    if (statusError) {
      state = "error";
    } else if (host && (host.state === "checking" || host.state === "updating")) {
      state = host.state;
    } else if (pending) {
      state = "requested";
    }

    return {
      configured: true,
      canRequest: deps.canRequest,
      state,
      runningRevision: deps.revision ?? host?.runningRevision ?? null,
      targetRevision: host?.targetRevision ?? null,
      releaseBranch: host?.releaseBranch ?? null,
      lastCheckedAt: host?.lastCheckedAt ?? null,
      lastOutcome: host?.lastOutcome ?? null,
      lastOutcomeAt: host?.lastOutcomeAt ?? null,
      lastMessage: host?.lastMessage ?? null,
      pendingRequest: pending,
      statusError,
    };
  }

  async function readHostStatus(updater: UpdaterConfig): Promise<ReadResult<HostUpdaterStatus>> {
    const result = await readBoundedJson(
      join(updater.statusDir, UPDATER_STATUS_FILENAME),
      UPDATER_MAX_STATUS_BYTES,
      HostUpdaterStatusSchema,
      "Updater status file",
    );

    if (result.kind === "error") {
      log("warn", "Rejected host updater status file", { reason: result.reason });
    }

    return result;
  }

  async function readPendingRequest(
    updater: UpdaterConfig,
  ): Promise<ReadResult<UpdateRequestMarker>> {
    const result = await readBoundedJson(
      join(updater.requestDir, UPDATER_REQUEST_FILENAME),
      UPDATER_MAX_REQUEST_BYTES,
      UpdateRequestMarkerSchema,
      "Updater request marker",
    );

    if (result.kind === "error") {
      log("warn", "Rejected updater request marker", { reason: result.reason });
    }

    return result;
  }

  async function getStatus(): Promise<UpdateStatus> {
    if (!deps.updater) return unconfiguredStatus();

    const [hostResult, pendingResult] = await Promise.all([
      readHostStatus(deps.updater),
      readPendingRequest(deps.updater),
    ]);

    return composeStatus(hostResult, pendingResult);
  }

  async function writeOrCoalesce(updater: UpdaterConfig): Promise<RequestUpdateOutcome> {
    if (!(await ensureRequestDir(updater.requestDir))) {
      log("error", "Updater request directory is unavailable");

      return {
        ok: false,
        status: 503,
        code: "unavailable",
        message: "Updater request directory is not available",
      };
    }

    const [hostResult, existingResult] = await Promise.all([
      readHostStatus(updater),
      readPendingRequest(updater),
    ]);

    if (
      hostResult.kind === "ok" &&
      (hostResult.data.state === "checking" || hostResult.data.state === "updating")
    ) {
      return {
        ok: true,
        result: {
          outcome: "in-progress",
          coalesced: true,
          requestId: null,
          requestedAt: null,
          status: composeStatus(hostResult, existingResult),
        },
      };
    }

    if (existingResult.kind === "ok") {
      return {
        ok: true,
        result: {
          outcome: "coalesced",
          coalesced: true,
          requestId: existingResult.data.requestId,
          requestedAt: existingResult.data.requestedAt,
          status: composeStatus(hostResult, existingResult),
        },
      };
    }

    if (existingResult.kind === "error") {
      return {
        ok: false,
        status: 503,
        code: "unavailable",
        message: existingResult.publicMessage,
      };
    }

    const marker: UpdateRequestMarker = {
      schemaVersion: UPDATER_SCHEMA_VERSION,
      requestId: randomId(),
      requestedAt: now().toISOString(),
    };

    const requestPath = join(updater.requestDir, UPDATER_REQUEST_FILENAME);
    const tmpPath = join(updater.requestDir, `.request.${marker.requestId}.tmp`);

    let wroteTmp = false;

    try {
      const handle = await open(
        tmpPath,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o640,
      );

      wroteTmp = true;

      try {
        await handle.writeFile(`${JSON.stringify(marker)}\n`, "utf8");
        await handle.datasync();
      } finally {
        await handle.close();
      }

      // Atomic publish without overwriting an existing marker: EEXIST means another request won.
      await link(tmpPath, requestPath);

      return {
        ok: true,
        result: {
          outcome: "queued",
          coalesced: false,
          requestId: marker.requestId,
          requestedAt: marker.requestedAt,
          status: composeStatus(hostResult, { kind: "ok", data: marker }),
        },
      };
    } catch (error) {
      const parsedError = ErrnoSchema.safeParse(error);
      const code = parsedError.success ? parsedError.data.code : null;

      if (code === "EEXIST") {
        const current = await readPendingRequest(updater);

        if (current.kind === "ok") {
          return {
            ok: true,
            result: {
              outcome: "coalesced",
              coalesced: true,
              requestId: current.data.requestId,
              requestedAt: current.data.requestedAt,
              status: composeStatus(hostResult, current),
            },
          };
        }

        if (current.kind === "missing") {
          const refreshed = await getStatus();

          return {
            ok: true,
            result: {
              outcome: "coalesced",
              coalesced: true,
              requestId: null,
              requestedAt: null,
              status: refreshed,
            },
          };
        }

        return {
          ok: false,
          status: 503,
          code: "unavailable",
          message: current.publicMessage,
        };
      }

      log("error", "Failed to write update request marker", { reason: code ?? "write-failed" });

      return {
        ok: false,
        status: 503,
        code: "unavailable",
        message: "Could not write update request",
      };
    } finally {
      if (wroteTmp) await unlink(tmpPath).catch(() => {});
    }
  }

  async function requestUpdate(): Promise<RequestUpdateOutcome> {
    if (!deps.canRequest) {
      return {
        ok: false,
        status: 403,
        code: "forbidden",
        message: "Update requests require authentication",
      };
    }

    const updater = deps.updater;

    if (!updater) {
      return {
        ok: false,
        status: 503,
        code: "unavailable",
        message: "Host updater is not configured",
      };
    }

    if (inFlight) {
      const shared = await inFlight;

      if (!shared.ok) return shared;

      return {
        ok: true,
        result: {
          ...shared.result,
          outcome: shared.result.outcome === "queued" ? "coalesced" : shared.result.outcome,
          coalesced: true,
        },
      };
    }

    inFlight = writeOrCoalesce(updater);

    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  }

  return { getStatus, requestUpdate };
}
