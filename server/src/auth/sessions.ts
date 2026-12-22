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

const LoginFlowSchema = z.object({
  state: z.string(),
  nonce: z.string(),
  codeVerifier: z.string(),
  returnTo: z.string(),
});

/** A pending sign-in: what the callback needs to check the provider's answer. */
export type LoginFlow = z.infer<typeof LoginFlowSchema>;

export interface SessionStoreOptions {
  secret: string;
  idleMs: number;
  absoluteMs: number;
  now?: () => number;
}

const FLOW_TTL_MS = 10 * 60_000;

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

const SealedFlowSchema = LoginFlowSchema.extend({ createdAt: z.number() });

const POLICY_PREFERENCE = "authPolicy";

/** What a sealed value is for; each purpose has its own key, so one kind cannot stand in for another. */
type SealPurpose = "id-token" | "login-flow";

function newOpaqueId(): string {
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

  #key(purpose: SealPurpose): Buffer {
    return Buffer.from(hkdfSync("sha256", this.#options.secret, "brain-app", purpose, 32));
  }

  /** Encrypts and authenticates (AES-256-GCM, key derived from SESSION_SECRET): a copy of app.db does not
   * reveal an ID token, and a browser can neither read nor change its pending sign-in. */
  #seal(purpose: SealPurpose, value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.#key(purpose), iv);
    const sealed = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);

    return [
      "v1",
      ...[iv, cipher.getAuthTag(), sealed].map((part) => part.toString("base64url")),
    ].join(".");
  }

  #open(purpose: SealPurpose, value: string | null): string | null {
    const [version, iv, tag, sealed] = value?.split(".") ?? [];

    if (version !== "v1" || !iv || !tag || sealed === undefined) return null;

    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        this.#key(purpose),
        Buffer.from(iv, "base64url"),
        { authTagLength: 16 },
      );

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
        idToken === null ? null : this.#seal("id-token", idToken),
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
      idToken: this.#open("id-token", row.data.id_token),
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

  /**
   * Ends every session when the rules for who may enter changed since the last start, so that removing
   * someone from the allowlist signs them out. Returns whether they had changed.
   */
  applyPolicy(policy: string): boolean {
    return this.#db.transaction(() => {
      const value = JSON.stringify(policy);

      const same = this.#db
        .prepare("SELECT 1 FROM preferences WHERE key = ? AND value = ?")
        .get(POLICY_PREFERENCE, value);

      if (same) return false;

      this.#db.prepare("DELETE FROM auth_sessions").run();
      this.#db
        .prepare(
          "INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .run(POLICY_PREFERENCE, value);

      return true;
    })();
  }

  /** Seals a pending sign-in for the browser that started it: nothing is kept here, so a flood of
   * /auth/login has nothing to fill. */
  sealFlow(flow: LoginFlow): string {
    return this.#seal("login-flow", JSON.stringify({ ...flow, createdAt: this.#now() }));
  }

  /** The pending sign-in in a cookie, or null when it was not sealed here or is over ten minutes old. */
  openFlow(sealed: string): LoginFlow | null {
    const json = this.#open("login-flow", sealed);

    if (json === null) return null;

    const flow = SealedFlowSchema.parse(JSON.parse(json));

    return this.#now() - flow.createdAt > FLOW_TTL_MS ? null : flow;
  }

  /** Drops expired sessions. */
  purge(): void {
    const now = this.#now();

    this.#db
      .prepare("DELETE FROM auth_sessions WHERE expires_at <= ? OR last_seen_at <= ?")
      .run(now, now - this.#options.idleMs);
  }

  close(): void {
    this.#db.close();
  }
}
