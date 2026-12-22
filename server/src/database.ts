import Database from "better-sqlite3";
import { AppTaskSchema } from "@brain/shared";
import { z } from "zod";

/** Each entry is applied once, in order; `PRAGMA user_version` records how many have run. */
const MIGRATIONS: Array<(db: Database.Database) => void> = [
  (db) => {
    db.exec(`CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  },
  (db) => {
    const existingTasks =
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_tasks'")
        .get() !== undefined;

    if (existingTasks)
      db.prepare(
        "INSERT OR IGNORE INTO preferences (key, value) VALUES ('legacyTasksImported', 'true')",
      ).run();
    db.exec(`CREATE TABLE IF NOT EXISTS app_tasks (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', due TEXT,
    priority TEXT NOT NULL DEFAULT 'normal', done INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
    sourcePath TEXT UNIQUE
  )`);

    db.exec(`CREATE TABLE IF NOT EXISTS legacy_task_imports (sourcePath TEXT PRIMARY KEY);
    INSERT OR IGNORE INTO legacy_task_imports SELECT sourcePath FROM app_tasks WHERE sourcePath IS NOT NULL;`);
    db.exec(`CREATE TABLE IF NOT EXISTS task_lists (
    id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, createdAt TEXT NOT NULL
  )`);

    const columns = z
      .array(z.object({ name: z.string() }))
      .parse(db.pragma("table_info(app_tasks)"));

    if (!columns.some((column) => column.name === "listId"))
      db.exec("ALTER TABLE app_tasks ADD COLUMN listId TEXT REFERENCES task_lists(id)");
  },
  (db) => {
    // OIDC sign-in: sessions are stored by a keyed hash of their id, so a copy of app.db cannot be
    // replayed as cookies; login_flows hold one pending authorization request each.
    db.exec(`CREATE TABLE auth_sessions (
    id_hash TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    profile TEXT NOT NULL,
    id_token TEXT,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE auth_login_flows (
    state_hash TEXT PRIMARY KEY,
    nonce TEXT NOT NULL,
    code_verifier TEXT NOT NULL,
    return_to TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );`);
  },
  (db) => {
    db.exec("ALTER TABLE app_tasks ADD COLUMN attachments TEXT");
  },
  (db) => {
    // Per-client bearer tokens for the authenticated /mcp endpoint: stored by SHA-256 hash only,
    // never in plaintext, with explicit opt-in for private vault visibility.
    db.exec(`CREATE TABLE mcp_tokens (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    allow_private INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER,
    expires_at INTEGER,
    revoked_at INTEGER
  );`);
  },
  (db) => {
    // A share is part of its task and goes away with it. The key is kept so the owner can copy the same
    // link again: it opens one task whose text sits in this very file.
    db.exec(`CREATE TABLE task_shares (
    taskId TEXT PRIMARY KEY REFERENCES app_tasks(id) ON DELETE CASCADE,
    person TEXT NOT NULL DEFAULT '',
    started INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    answeredAt TEXT,
    withNotes INTEGER NOT NULL DEFAULT 0,
    key TEXT,
    keyHash TEXT NOT NULL UNIQUE,
    expiresAt TEXT NOT NULL
  );`);
    importAssignments(db);
  },
  (db) => {
    // Study time: subjects, the sessions recorded for them, and the goals and running timer as settings.
    db.exec(`CREATE TABLE IF NOT EXISTS study_subjects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    cfu INTEGER,
    weeklyMinutes INTEGER,
    exams TEXT NOT NULL DEFAULT '[]',
    archived INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS study_sessions (
    id TEXT PRIMARY KEY,
    subjectId TEXT REFERENCES study_subjects(id) ON DELETE SET NULL,
    day TEXT NOT NULL,
    minutes INTEGER NOT NULL,
    mode TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS study_sessions_day ON study_sessions(day);`);
  },
];

const assignmentRow = z.object({
  id: z.string(),
  project: z.string(),
  person: z.string(),
  title: z.string(),
  status: z.string(),
  note: z.string(),
  version: z.number(),
  updated: z.number(),
  secret: z.string().nullable(),
  expires: z.number().nullable(),
});

/**
 * Shared tasks used to be records of their own (`assignments`). Each becomes an ordinary task linked to
 * its project, and links already sent keep working. The old table is left as it was.
 */
function importAssignments(db: Database.Database): void {
  const exists = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'assignments'")
    .get();

  if (!exists) return;

  for (const raw of db.prepare("SELECT * FROM assignments").all()) {
    const row = assignmentRow.parse(raw);
    const updatedAt = new Date(row.updated).toISOString();
    const attachments = AppTaskSchema.shape.attachments.safeParse([row.project]);

    db.prepare(
      `INSERT INTO app_tasks (id, title, done, version, createdAt, updatedAt, attachments)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id,
      row.title,
      row.status === "Done" ? 1 : 0,
      row.version,
      updatedAt,
      updatedAt,
      JSON.stringify(attachments.success ? attachments.data : []),
    );

    if (row.secret === null || row.expires === null) continue;

    db.prepare(
      `INSERT INTO task_shares (taskId, person, started, note, answeredAt, keyHash, expiresAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id,
      row.person,
      row.status === "In progress" ? 1 : 0,
      row.note,
      row.version > 1 ? updatedAt : null,
      row.secret,
      new Date(row.expires).toISOString(),
    );
  }
}

function migrate(db: Database.Database): void {
  const applied = z.number().parse(db.pragma("user_version", { simple: true }));

  for (const [offset, sql] of MIGRATIONS.slice(applied).entries()) {
    db.transaction(() => {
      sql(db);
      db.pragma(`user_version = ${applied + offset + 1}`);
    })();
  }
}

export function openAppDatabase(path: string): Database.Database {
  const db = new Database(path);

  try {
    db.pragma("foreign_keys = ON");
    db.pragma("busy_timeout = 5000");

    if (path !== ":memory:") db.pragma("journal_mode = WAL");
    migrate(db);

    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
