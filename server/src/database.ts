import Database from "better-sqlite3";
import { z } from "zod";

/** Each entry is applied once, in order; `PRAGMA user_version` records how many have run. */
const MIGRATIONS: Array<(db: Database.Database) => void> = [
  (db) => {
    db.exec(`CREATE TABLE threads (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    model TEXT NOT NULL,
    pinned_provider TEXT,
    pinned_until TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    attachments TEXT NOT NULL,
    run_id TEXT,
    tools TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX messages_thread ON messages(thread_id, seq);
  CREATE TABLE runs (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,
    status TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    continues TEXT,
    fallback_reason TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    change TEXT,
    error TEXT,
    worktree TEXT
  );
  CREATE INDEX runs_thread ON runs(thread_id, seq);
  CREATE TABLE thread_sessions (
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    session_id TEXT NOT NULL,
    PRIMARY KEY (thread_id, provider)
  );
  CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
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
];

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
