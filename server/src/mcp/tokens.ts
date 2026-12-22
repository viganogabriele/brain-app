import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

import {
  MCP_TOKEN_PREFIX,
  type McpTokenCreateInput,
  type McpTokenCreateResult,
  type McpTokenSummary,
} from "@brain/shared";
import type Database from "better-sqlite3";
import { z } from "zod";

import { openAppDatabase } from "../database.ts";

export interface AuthenticatedMcpToken {
  id: string;
  name: string;
  allowPrivate: boolean;
  readOnly: boolean;
}

export interface McpTokenStoreOptions {
  now?: () => number;
}

/** Writing last_used_at on every call would turn reads into writes; once a minute is plenty. */
const TOUCH_EVERY_MS = 60_000;
const DAY_MS = 86_400_000;
const PREFIX_DISPLAY_LENGTH = MCP_TOKEN_PREFIX.length + 6;
const MIN_TOKEN_LENGTH = MCP_TOKEN_PREFIX.length + 32;
const MAX_TOKEN_LENGTH = 256;

const TokenRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string(),
  token_hash: z.string(),
  allow_private: z.union([z.literal(0), z.literal(1)]),
  read_only: z.union([z.literal(0), z.literal(1)]),
  created_at: z.number(),
  last_used_at: z.number().nullable(),
  expires_at: z.number().nullable(),
  revoked_at: z.number().nullable(),
});

type TokenRow = z.infer<typeof TokenRowSchema>;

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function toSummary(row: TokenRow): McpTokenSummary {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    allowPrivate: row.allow_private === 1,
    readOnly: row.read_only === 1,
    createdAt: new Date(row.created_at).toISOString(),
    lastUsedAt: row.last_used_at === null ? null : new Date(row.last_used_at).toISOString(),
    expiresAt: row.expires_at === null ? null : new Date(row.expires_at).toISOString(),
    revokedAt: row.revoked_at === null ? null : new Date(row.revoked_at).toISOString(),
  };
}

function hashesMatch(leftHex: string, rightHex: string): boolean {
  const left = Buffer.from(leftHex, "utf8");
  const right = Buffer.from(rightHex, "utf8");

  return left.length === right.length && timingSafeEqual(left, right);
}

export function openMcpTokenStore(path: string, options: McpTokenStoreOptions = {}) {
  const db: Database.Database = openAppDatabase(path);
  const now = options.now ?? Date.now;

  function list(): McpTokenSummary[] {
    return db
      .prepare(
        "SELECT id, name, prefix, token_hash, allow_private, read_only, created_at, last_used_at, expires_at, revoked_at FROM mcp_tokens ORDER BY created_at DESC, rowid DESC",
      )
      .all()
      .map((row) => toSummary(TokenRowSchema.parse(row)));
  }

  function create(input: McpTokenCreateInput): McpTokenCreateResult {
    const id = randomUUID();
    const token = `${MCP_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
    const prefix = token.slice(0, PREFIX_DISPLAY_LENGTH);
    const tokenHash = hashToken(token);
    const createdAt = now();

    const expiresAt =
      input.expiresInDays !== undefined && input.expiresInDays !== null
        ? createdAt + input.expiresInDays * DAY_MS
        : null;

    const allowPrivate = input.allowPrivate ? 1 : 0;
    const readOnly = input.readOnly ? 1 : 0;

    db.prepare(
      "INSERT INTO mcp_tokens (id, name, prefix, token_hash, allow_private, read_only, created_at, last_used_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL)",
    ).run(id, input.name, prefix, tokenHash, allowPrivate, readOnly, createdAt, expiresAt);

    return {
      token,
      record: toSummary({
        id,
        name: input.name,
        prefix,
        token_hash: tokenHash,
        allow_private: allowPrivate,
        read_only: readOnly,
        created_at: createdAt,
        last_used_at: null,
        expires_at: expiresAt,
        revoked_at: null,
      }),
    };
  }

  function authenticate(rawToken: string): AuthenticatedMcpToken | null {
    if (
      !rawToken.startsWith(MCP_TOKEN_PREFIX) ||
      rawToken.length < MIN_TOKEN_LENGTH ||
      rawToken.length > MAX_TOKEN_LENGTH
    ) {
      return null;
    }

    const digest = hashToken(rawToken);

    const parsed = TokenRowSchema.safeParse(
      db
        .prepare(
          "SELECT id, name, prefix, token_hash, allow_private, read_only, created_at, last_used_at, expires_at, revoked_at FROM mcp_tokens WHERE token_hash = ?",
        )
        .get(digest),
    );

    if (!parsed.success) return null;

    const row = parsed.data;

    if (!hashesMatch(row.token_hash, digest)) return null;

    const currentTime = now();

    if (row.revoked_at !== null) return null;

    if (row.expires_at !== null && currentTime >= row.expires_at) return null;

    if (row.last_used_at === null || currentTime - row.last_used_at >= TOUCH_EVERY_MS) {
      db.prepare("UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?").run(currentTime, row.id);
    }

    return {
      id: row.id,
      name: row.name,
      allowPrivate: row.allow_private === 1,
      readOnly: row.read_only === 1,
    };
  }

  function revoke(id: string): boolean {
    const result = db
      .prepare("UPDATE mcp_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?")
      .run(now(), id);

    return result.changes > 0;
  }

  function remove(id: string): boolean {
    return db.prepare("DELETE FROM mcp_tokens WHERE id = ?").run(id).changes > 0;
  }

  function close(): void {
    db.close();
  }

  return {
    list,
    create,
    authenticate,
    revoke,
    remove,
    close,
  };
}

export type McpTokenStore = ReturnType<typeof openMcpTokenStore>;
