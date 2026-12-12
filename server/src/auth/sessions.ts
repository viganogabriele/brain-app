import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

import type Database from "better-sqlite3";
import { z } from "zod";

import { openAppDatabase } from "../database.ts";

/** What the app shows about the signed-in person: from the ID token's claims, never a token itself. */
export const SessionUserSchema = z.object({
  sub: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  picture: z.string().nullable(),
});

export type SessionUser = z.infer<typeof SessionUserSchema>;

export interface Session {
  user: SessionUser;
  /** Kept only to name the session at the provider's logout (`id_token_hint`). */
  idToken: string | null;
  createdAt: number;
  expiresAt: number;
  idleExpiresAt: number;
}

export interface NewSession {
  id: string;
  session: Session;
}

export interface LoginFlow {
  nonce: string;
  codeVerifier: string;
  returnTo: string;
}

export interface SessionStoreOptions {
  secret: string;
  idleMs: number;
  absoluteMs: number;
  now?: () => number;
}

const FLOW_TTL_MS = 10 * 60_000;

/** Pending sign-ins kept at most; the oldest go first (a flood of /auth/login cannot grow the table). */
const MAX_FLOWS = 2000;

/** Writing last_seen on every request would turn reads into writes; once a minute is precise enough. */
const TOUCH_EVERY_MS = 60_000;

const SessionRowSchema = z.object({
  subject: z.string(),
  profile: z.string(),
  id_token: z.string().nullable(),
  created_at: z.number(),
  last_seen_at: z.number(),
  expires_at: z.number(),
});

const FlowRowSchema = z.object({
  nonce: z.string(),
  code_verifier: z.string(),
  return_to: z.string(),
  created_at: z.number(),
});

export function newOpaqueId(): string {
  return randomBytes(32).toString("base64url");
}

export class SessionStore {
  readonly #db: Database.Database;
  readonly #options: SessionStoreOptions;
  readonly #now: () => number;

  constructor(path: string, options: SessionStoreOptions) {
    this.#db = openAppDatabase(path);
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  #hash(value: string): string {
    return createHmac("sha256", this.#options.secret).update(value).digest("base64url");
  }

  /** The ID token is stored encrypted (AES-256-GCM, key derived from SESSION_SECRET): a copy of app.db
   * does not reveal it. */
  #key(): Buffer {
    return Buffer.from(hkdfSync("sha256", this.#options.secret, "brain-app", "id-token", 32));
  }

  #seal(value: string | null): string | null {
    if (value === null) return null;

    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.#key(), iv);
    const sealed = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);

    return [
      "v1",
      ...[iv, cipher.getAuthTag(), sealed].map((part) => part.toString("base64url")),
    ].join(".");
  }

  #open(value: string | null): string | null {
    const [version, iv, tag, sealed] = value?.split(".") ?? [];

    if (version !== "v1" || !iv || !tag || sealed === undefined) return null;

    try {
      const decipher = createDecipheriv("aes-256-gcm", this.#key(), Buffer.from(iv, "base64url"));
      decipher.setAuthTag(Buffer.from(tag, "base64url"));

      return Buffer.concat([
        decipher.update(Buffer.from(sealed, "base64url")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      return null;
    }
  }

  /** A new session for a person who just signed in; the returned id goes in the cookie only. */
  create(user: SessionUser, idToken: string | null): NewSession {
    const id = newOpaqueId();
    const now = this.#now();
    const expiresAt = now + this.#options.absoluteMs;

    this.#db
      .prepare(
        "INSERT INTO auth_sessions (id_hash, subject, profile, id_token, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        this.#hash(id),
        user.sub,
        JSON.stringify(user),
        this.#seal(idToken),
        now,
        now,
        expiresAt,
      );

    return {
      id,
      session: {
        user,
        idToken,
        createdAt: now,
        expiresAt,
        idleExpiresAt: now + this.#options.idleMs,
      },
    };
  }

  /** The live session for a cookie value, or null when unknown, idle too long or past its lifetime. */
  get(id: string): Session | null {
    const hash = this.#hash(id);

    const row = SessionRowSchema.safeParse(
      this.#db
        .prepare(
          "SELECT subject, profile, id_token, created_at, last_seen_at, expires_at FROM auth_sessions WHERE id_hash = ?",
        )
        .get(hash),
    );

    if (!row.success) return null;

    const now = this.#now();
    const idleExpiresAt = row.data.last_seen_at + this.#options.idleMs;

    if (now >= row.data.expires_at || now >= idleExpiresAt) {
      this.#db.prepare("DELETE FROM auth_sessions WHERE id_hash = ?").run(hash);

      return null;
    }

    const user = SessionUserSchema.safeParse(JSON.parse(row.data.profile));

    if (!user.success) return null;

    let lastSeen = row.data.last_seen_at;

    if (now - lastSeen >= TOUCH_EVERY_MS) {
      this.#db
        .prepare("UPDATE auth_sessions SET last_seen_at = ? WHERE id_hash = ?")
        .run(now, hash);
      lastSeen = now;
    }

    return {
      user: user.data,
      idToken: this.#open(row.data.id_token),
      createdAt: row.data.created_at,
      expiresAt: row.data.expires_at,
      idleExpiresAt: lastSeen + this.#options.idleMs,
    };
  }

  /** Whether a cookie value still names a live session, without counting this as activity. */
  isLive(id: string): boolean {
    const row = SessionRowSchema.safeParse(
      this.#db
        .prepare(
          "SELECT subject, profile, id_token, created_at, last_seen_at, expires_at FROM auth_sessions WHERE id_hash = ?",
        )
        .get(this.#hash(id)),
    );

    const now = this.#now();

    return (
      row.success && now < row.data.expires_at && now < row.data.last_seen_at + this.#options.idleMs
    );
  }

  revoke(id: string): void {
    this.#db.prepare("DELETE FROM auth_sessions WHERE id_hash = ?").run(this.#hash(id));
  }

  /** Remembers a pending sign-in under its `state`; it can be used once, within ten minutes. */
  startFlow(state: string, flow: LoginFlow): void {
    this.#db
      .prepare(
        "INSERT INTO auth_login_flows (state_hash, nonce, code_verifier, return_to, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(this.#hash(state), flow.nonce, flow.codeVerifier, flow.returnTo, this.#now());
    this.#db
      .prepare(
        "DELETE FROM auth_login_flows WHERE state_hash NOT IN (SELECT state_hash FROM auth_login_flows ORDER BY created_at DESC LIMIT ?)",
      )
      .run(MAX_FLOWS);
  }

  takeFlow(state: string): LoginFlow | null {
    const hash = this.#hash(state);

    const row = FlowRowSchema.safeParse(
      this.#db
        .prepare(
          "SELECT nonce, code_verifier, return_to, created_at FROM auth_login_flows WHERE state_hash = ?",
        )
        .get(hash),
    );

    this.#db.prepare("DELETE FROM auth_login_flows WHERE state_hash = ?").run(hash);

    if (!row.success || this.#now() - row.data.created_at > FLOW_TTL_MS) return null;

    return {
      nonce: row.data.nonce,
      codeVerifier: row.data.code_verifier,
      returnTo: row.data.return_to,
    };
  }

  /** Drops expired sessions and abandoned sign-ins. */
  purge(): void {
    const now = this.#now();

    this.#db
      .prepare("DELETE FROM auth_sessions WHERE expires_at <= ? OR last_seen_at <= ?")
      .run(now, now - this.#options.idleMs);
    this.#db.prepare("DELETE FROM auth_login_flows WHERE created_at <= ?").run(now - FLOW_TTL_MS);
  }

  close(): void {
    this.#db.close();
  }
}
