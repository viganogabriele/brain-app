import { z } from "zod";

export const UPDATER_SCHEMA_VERSION = 1 as const;
export const UPDATER_STATUS_FILENAME = "status.json";
export const UPDATER_REQUEST_FILENAME = "request.json";

/** Upper bound on `<UPDATER_STATUS_DIR>/status.json` read by the server (16 KiB). */
export const UPDATER_MAX_STATUS_BYTES = 16_384;

/** Upper bound on `<UPDATER_REQUEST_DIR>/request.json` read by the server (4 KiB). */
export const UPDATER_MAX_REQUEST_BYTES = 4_096;

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);

    if (code < 0x20 || code === 0x7f) return true;
  }

  return false;
}

export const RevisionSchema = z.string().regex(/^[0-9A-Za-z._-]{1,64}$/);

export const ReleaseBranchSchema = z
  .string()
  .regex(/^[0-9A-Za-z._/-]{1,64}$/)
  .refine((value) => !value.includes("..") && !value.startsWith("/") && !value.endsWith("/"));

const SafeMessageSchema = z
  .string()
  .max(240)
  .refine((value) => !hasControlCharacter(value));

export const HostUpdaterStateSchema = z.enum(["idle", "checking", "updating"]);

export type HostUpdaterState = z.infer<typeof HostUpdaterStateSchema>;

export const UpdaterOutcomeSchema = z.enum([
  "up-to-date",
  "updated",
  "skipped",
  "failed",
  "rolled-back",
]);

export type UpdaterOutcome = z.infer<typeof UpdaterOutcomeSchema>;

/** Host-written read-only status JSON at `<UPDATER_STATUS_DIR>/status.json`. */
export const HostUpdaterStatusSchema = z.object({
  schemaVersion: z.literal(UPDATER_SCHEMA_VERSION),
  state: HostUpdaterStateSchema,
  runningRevision: RevisionSchema.nullable().default(null),
  targetRevision: RevisionSchema.nullable().default(null),
  releaseBranch: ReleaseBranchSchema.nullable().default(null),
  lastCheckedAt: z.iso.datetime().nullable().default(null),
  lastOutcome: UpdaterOutcomeSchema.nullable().default(null),
  lastOutcomeAt: z.iso.datetime().nullable().default(null),
  lastMessage: SafeMessageSchema.nullable().default(null),
  lastRequestId: z.uuid().nullable().default(null),
  updatedAt: z.iso.datetime().nullable().default(null),
});

export type HostUpdaterStatus = z.infer<typeof HostUpdaterStatusSchema>;

/** Coalesced request marker JSON written by `brain-app` at `<UPDATER_REQUEST_DIR>/request.json`. */
export const UpdateRequestMarkerSchema = z.object({
  schemaVersion: z.literal(UPDATER_SCHEMA_VERSION),
  requestId: z.uuid(),
  requestedAt: z.iso.datetime(),
});

export type UpdateRequestMarker = z.infer<typeof UpdateRequestMarkerSchema>;

export const PendingUpdateRequestSchema = z.object({
  requestId: z.uuid(),
  requestedAt: z.iso.datetime(),
});

export type PendingUpdateRequest = z.infer<typeof PendingUpdateRequestSchema>;

export const UpdateControlStateSchema = z.enum([
  "unconfigured",
  "idle",
  "requested",
  "checking",
  "updating",
  "error",
]);

export type UpdateControlState = z.infer<typeof UpdateControlStateSchema>;

/** Response of `GET /api/update`. */
export const UpdateStatusSchema = z.object({
  configured: z.boolean(),
  canRequest: z.boolean(),
  state: UpdateControlStateSchema,
  runningRevision: RevisionSchema.nullable(),
  targetRevision: RevisionSchema.nullable(),
  releaseBranch: ReleaseBranchSchema.nullable(),
  lastCheckedAt: z.iso.datetime().nullable(),
  lastOutcome: UpdaterOutcomeSchema.nullable(),
  lastOutcomeAt: z.iso.datetime().nullable(),
  lastMessage: SafeMessageSchema.nullable(),
  pendingRequest: PendingUpdateRequestSchema.nullable(),
  statusError: z.string().max(240).nullable(),
});

export type UpdateStatus = z.infer<typeof UpdateStatusSchema>;

export const UpdateRequestOutcomeSchema = z.enum(["queued", "coalesced", "in-progress"]);

export type UpdateRequestOutcome = z.infer<typeof UpdateRequestOutcomeSchema>;

/** Response of `POST /api/update/request` (HTTP 202 Accepted). */
export const UpdateRequestResultSchema = z.object({
  outcome: UpdateRequestOutcomeSchema,
  coalesced: z.boolean(),
  requestId: z.uuid().nullable(),
  requestedAt: z.iso.datetime().nullable(),
  status: UpdateStatusSchema,
});

export type UpdateRequestResult = z.infer<typeof UpdateRequestResultSchema>;
