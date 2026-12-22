import { z } from "zod";

import { ScalarSchema } from "./vault.ts";

/**
 * HTTP API. Dashboard reads accept `?private=1`; without it, private items, files and lines are not in
 * the response at all (SPEC §5.1). Paths inside URLs are vault paths with each segment URI-encoded.
 *
 *
 * Read (Phase 1)
 *   GET  /api/meta                         → Meta
 *   GET  /api/collections/:name/items      → ItemSummary[]                  404 unknown collection
 *   GET  /api/notes                        → ItemSummary[]  (items with no collection, by path)
 *   GET  /api/delegations                  → DelegationRegister (read-only vault register)
 *   GET  /api/items/:path{.+}              → ItemDetail                     404 unknown or hidden
 *   GET  /api/today                        → Today
 *   GET  /api/agenda?from=&to=             → AgendaEntry[]  (all collections, inclusive range)
 *   GET  /api/graph                        → Graph
 *   GET  /api/search?q=&limit=             → SearchResult[]
 *   GET  /api/problems                     → Problem[]
 *   GET  /api/changes?path=&limit=         → Commit[]   (newest first; `path` = one file's history)
 *   GET  /api/events                       → text/event-stream of ServerEvent
 *
 * Write (Phase 2 undo, Phase 4 the rest). Success → WriteResult. Errors → ApiError.
 *   POST /api/ops/set-field                SetFieldRequest
 *   POST /api/ops/create-document          DocumentRequest
 *   POST /api/ops/create-item              CreateItemRequest
 *   POST /api/ops/write-source             WriteSourceRequest
 *   POST /api/ops/undo                     UndoRequest
 *
 * Tasks (application-owned, not vault Markdown)
 *   GET/POST /api/tasks                   → AppTask[] / AppTask
 *   POST /api/tasks/:id                 → AppTask (revision checked)
 *   GET/POST /api/task-lists               → TaskList[] / TaskList
 *   POST /api/task-lists/:id            → TaskList
 *   POST /api/tasks/:id/remove             → deletion result (revision checked)
 *   POST /api/task-lists/:id/remove        → deletion result
 *   GET /api/link-targets                  → GraphNode[] (without edges)
 *   GET /api/github/activity?path=         → GitHub activity (visibility-filtered)
 *   GET /api/update                        → UpdateStatus (host updater status, owner-only)
 *   POST /api/update/request               → UpdateRequestResult (202, parameterless, auth-only)
 *   GET/POST /api/mcp-tokens               → McpTokenSummary[] / McpTokenCreateResult (owner-only)
 *   POST /api/mcp-tokens/:id/revoke        → McpTokenActionResult (owner-only)
 *   POST /api/mcp-tokens/:id/delete        → McpTokenActionResult (owner-only)
 *   POST /mcp                              → Streamable HTTP MCP endpoint (Bearer token auth)
 */

export const PrivateQuerySchema = z.object({ private: z.enum(["0", "1"]).optional() });

export const SearchQuerySchema = PrivateQuerySchema.extend({
  q: z.string().max(200).default(""),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const AgendaQuerySchema = PrivateQuerySchema.extend({
  from: z.iso.date(),
  to: z.iso.date(),
});

export const ChangesQuerySchema = PrivateQuerySchema.extend({
  path: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(10),
});

/** A value written by the dashboard: a scalar or a list of scalars. Nested values are never written. */
export const WritableValueSchema = z.union([ScalarSchema, z.array(ScalarSchema)]);

export type WritableValue = z.infer<typeof WritableValueSchema>;

export const SetFieldRequestSchema = z.object({
  path: z.string().min(1),
  key: z.string().regex(/^[A-Za-z_][\w-]*$/),
  /** `null` writes an empty value (`key:`), it does not delete the key. */
  value: WritableValueSchema,
  baseHash: z.string().min(1),
});

export type SetFieldRequest = z.infer<typeof SetFieldRequestSchema>;

export const SetFieldsRequestSchema = z.object({
  path: z.string().min(1),
  baseHash: z.string().min(1),
  fields: z
    .record(z.string().regex(/^[A-Za-z_][\w-]*$/), WritableValueSchema)
    .refine((fields) => Object.keys(fields).length > 0),
});

export type SetFieldsRequest = z.infer<typeof SetFieldsRequestSchema>;

export const CreateItemRequestSchema = z.object({
  collection: z.string().min(1),
  fields: z.record(z.string(), WritableValueSchema),
});

export type CreateItemRequest = z.infer<typeof CreateItemRequestSchema>;

/** The most a document written through the app or MCP may hold. */
export const MAX_DOCUMENT_BYTES = 512 * 1024;

/** Length in UTF-8; this package has neither `Buffer` nor `TextEncoder`. */
export function utf8Length(text: string): number {
  let bytes = text.length;

  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);

    if (code > 0x7f) bytes += 1;

    // Each half of a surrogate pair is two of its four bytes.
    if (code > 0x7ff && (code < 0xd800 || code > 0xdfff)) bytes += 1;
  }

  return bytes;
}

/** Text that becomes the whole content of a vault file. */
export const DocumentContentSchema = z
  .string()
  .refine((value) => utf8Length(value) <= MAX_DOCUMENT_BYTES, "Content is larger than 512 KiB");

export const DocumentRequestSchema = z.object({
  name: z.string().trim().min(1).max(255),
  category: z.string().trim().min(1).max(80).default("inbox"),
  content: DocumentContentSchema.refine(
    (value) => !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value),
  ),
});

export type DocumentRequest = z.infer<typeof DocumentRequestSchema>;

export const WriteSourceRequestSchema = z.object({
  path: z.string().min(1),
  content: DocumentContentSchema,
  baseHash: z.string().min(1),
});

export type WriteSourceRequest = z.infer<typeof WriteSourceRequestSchema>;

export const UndoRequestSchema = z.object({ commit: z.string().regex(/^[0-9a-f]{7,40}$/) });

export type UndoRequest = z.infer<typeof UndoRequestSchema>;

export const WriteResultSchema = z.object({
  /** The commit the operation produced. */
  commit: z.string(),
  /** The file written (for create-item, the new file). Null for undo. */
  path: z.string().nullable(),
  /** The file's new content hash. Null for undo. */
  hash: z.string().nullable(),
});

export type WriteResult = z.infer<typeof WriteResultSchema>;

export const ApiErrorCodeSchema = z.enum([
  /** 400: malformed request. */
  "bad-request",
  /** 403: readonly file, or a nested value. */
  "readonly",
  /** 403: action forbidden in the current configuration (e.g. update request without auth). */
  "forbidden",
  /** 404: unknown path, collection, thread or run (or hidden by privacy). */
  "not-found",
  /** 409: the file changed since `baseHash`; or a revert that conflicts. */
  "conflict",
  /** 422: the write would violate the schema or the slug rules. */
  "invalid",
  /** 423: the clone is in a sync conflict; writes are stopped. */
  "sync-blocked",
  /** 401: `Tailscale-User-Login` differs from ALLOWED_USER. */
  "forbidden-user",
  /** 401: no session (AUTH_MODE=oidc); the app signs in again. */
  "unauthenticated",
  /** 401: the session ended (idle or past its lifetime); the app signs in again. */
  "session-expired",
  /** 429: too many requests from one address. */
  "rate-limited",
  /** 503: opt-in integration unavailable or not configured. */
  "unavailable",
  "internal",
]);

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({ code: ApiErrorCodeSchema, message: z.string() }),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;

/** `GET /api/session`: who is signed in (AUTH_MODE=oidc), from ID token claims; never a token. */
export const SessionInfoSchema = z.object({
  mode: z.enum(["oidc", "tailscale", "none"]),
  user: z
    .object({
      name: z.string().nullable(),
      email: z.string().nullable(),
      picture: z.string().nullable(),
    })
    .nullable(),
  expiresAt: z.string().nullable(),
});

export type SessionInfo = z.infer<typeof SessionInfoSchema>;
