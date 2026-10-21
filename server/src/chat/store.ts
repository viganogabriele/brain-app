import Database from "better-sqlite3";
import { z } from "zod";
import {
  ChangeSummarySchema,
  ModelChoiceSchema,
  ProviderNameSchema,
  RunStatusSchema,
  ToolStepSchema,
} from "@brain/shared";
import type { Message, ProviderName, Run, RunStatus, Thread } from "@brain/shared";

/** Each entry is applied once, in order; `PRAGMA user_version` records how many have run. */
const MIGRATIONS = [
  `CREATE TABLE threads (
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
  CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
];

const ThreadRow = z.object({
  id: z.string(),
  title: z.string(),
  model: ModelChoiceSchema,
  pinned_provider: ProviderNameSchema.nullable(),
  pinned_until: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

const MessageRow = z.object({
  id: z.string(),
  thread_id: z.string(),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  attachments: z.string(),
  run_id: z.string().nullable(),
  tools: z.string(),
  created_at: z.string(),
});

const RunRow = z.object({
  id: z.string(),
  thread_id: z.string(),
  message_id: z.string(),
  status: RunStatusSchema,
  provider: ProviderNameSchema,
  model: z.string(),
  continues: z.string().nullable(),
  fallback_reason: z.string().nullable(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  change: z.string().nullable(),
  error: z.string().nullable(),
  worktree: z.string().nullable(),
});

const JsonStrings = z.array(z.string());
const JsonTools = z.array(ToolStepSchema);

export type ThreadPatch = Partial<Omit<Thread, "id" | "createdAt">>;

export type RunPatch = Partial<Omit<Run, "id" | "threadId" | "messageId">>;

export interface ChatStore {
  createThread(thread: Thread): void;
  deleteThread(id: string): boolean;
  getThread(id: string): Thread | null;
  /** Most recently updated first. */
  listThreads(): Thread[];
  updateThread(id: string, patch: ThreadPatch): Thread | null;
  addMessage(message: Message): void;
  getMessage(id: string): Message | null;
  /** Oldest first. */
  listMessages(threadId: string): Message[];
  createRun(run: Run, worktree: string | null): void;
  getRun(id: string): Run | null;
  updateRun(id: string, patch: RunPatch): Run | null;
  /** Oldest first. */
  listRuns(threadId: string): Run[];
  /** Oldest first, across threads. */
  runsWithStatus(statuses: RunStatus[]): Run[];
  worktreeOf(runId: string): string | null;
  setWorktree(runId: string, worktree: string | null): void;
  getSession(threadId: string, provider: ProviderName): string | null;
  setSession(threadId: string, provider: ProviderName, sessionId: string): void;
  getPreference<S extends z.ZodType>(key: string, schema: S): z.infer<S> | null;
  setPreference<S extends z.ZodType>(key: string, schema: S, value: z.infer<S>): void;
  close(): void;
}

function threadOf(row: z.infer<typeof ThreadRow>): Thread {
  return {
    id: row.id,
    title: row.title,
    model: row.model,
    pinnedProvider: row.pinned_provider,
    pinnedUntil: row.pinned_until,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function messageOf(row: z.infer<typeof MessageRow>): Message {
  return {
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    text: row.text,
    attachments: JsonStrings.parse(JSON.parse(row.attachments)),
    runId: row.run_id,
    tools: JsonTools.parse(JSON.parse(row.tools)),
    createdAt: row.created_at,
  };
}

function runOf(row: z.infer<typeof RunRow>): Run {
  return {
    id: row.id,
    threadId: row.thread_id,
    messageId: row.message_id,
    status: row.status,
    provider: row.provider,
    model: row.model,
    continues: row.continues,
    fallbackReason: row.fallback_reason,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    change: row.change === null ? null : ChangeSummarySchema.parse(JSON.parse(row.change)),
    error: row.error,
  };
}

function migrate(db: Database.Database): void {
  const applied = z.number().parse(db.pragma("user_version", { simple: true }));

  for (const [offset, sql] of MIGRATIONS.slice(applied).entries()) {
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${applied + offset + 1}`);
    })();
  }
}

const THREAD_SQL = `INSERT INTO threads (id, title, model, pinned_provider, pinned_until, created_at, updated_at)
  VALUES (@id, @title, @model, @pinned_provider, @pinned_until, @created_at, @updated_at)
  ON CONFLICT(id) DO UPDATE SET title = @title, model = @model, pinned_provider = @pinned_provider,
    pinned_until = @pinned_until, updated_at = @updated_at`;

const RUN_SQL = `INSERT INTO runs (id, thread_id, message_id, status, provider, model, continues,
    fallback_reason, created_at, started_at, finished_at, change, error, worktree)
  VALUES (@id, @thread_id, @message_id, @status, @provider, @model, @continues, @fallback_reason,
    @created_at, @started_at, @finished_at, @change, @error, @worktree)
  ON CONFLICT(id) DO UPDATE SET status = @status, provider = @provider, model = @model,
    fallback_reason = @fallback_reason, started_at = @started_at, finished_at = @finished_at,
    change = @change, error = @error`;

function threadParams(thread: Thread) {
  return {
    id: thread.id,
    title: thread.title,
    model: thread.model,
    pinned_provider: thread.pinnedProvider,
    pinned_until: thread.pinnedUntil,
    created_at: thread.createdAt,
    updated_at: thread.updatedAt,
  };
}

function runParams(run: Run, worktree: string | null) {
  return {
    id: run.id,
    thread_id: run.threadId,
    message_id: run.messageId,
    status: run.status,
    provider: run.provider,
    model: run.model,
    continues: run.continues,
    fallback_reason: run.fallbackReason,
    created_at: run.createdAt,
    started_at: run.startedAt,
    finished_at: run.finishedAt,
    change: run.change === null ? null : JSON.stringify(run.change),
    error: run.error,
    worktree,
  };
}

export function openStore(file: string): ChatStore {
  const db = new Database(file);
  db.pragma("foreign_keys = ON");

  if (file !== ":memory:") db.pragma("journal_mode = WAL");
  migrate(db);

  const store: ChatStore = {
    createThread(thread) {
      db.prepare(THREAD_SQL).run(threadParams(thread));
    },
    deleteThread(id) {
      return db.prepare("DELETE FROM threads WHERE id = ?").run(id).changes > 0;
    },
    getThread(id) {
      const row = db.prepare("SELECT * FROM threads WHERE id = ?").get(id);

      return row === undefined ? null : threadOf(ThreadRow.parse(row));
    },
    listThreads() {
      return db
        .prepare("SELECT * FROM threads ORDER BY updated_at DESC, rowid DESC")
        .all()
        .map((row) => threadOf(ThreadRow.parse(row)));
    },
    updateThread(id, patch) {
      const current = store.getThread(id);

      if (!current) return null;
      const next = { ...current, ...patch };
      db.prepare(THREAD_SQL).run(threadParams(next));

      return next;
    },
    addMessage(message) {
      db.prepare(
        `INSERT INTO messages (id, thread_id, role, text, attachments, run_id, tools, created_at)
        VALUES (@id, @thread_id, @role, @text, @attachments, @run_id, @tools, @created_at)`,
      ).run({
        id: message.id,
        thread_id: message.threadId,
        role: message.role,
        text: message.text,
        attachments: JSON.stringify(message.attachments),
        run_id: message.runId,
        tools: JSON.stringify(message.tools),
        created_at: message.createdAt,
      });
    },
    getMessage(id) {
      const row = db.prepare("SELECT * FROM messages WHERE id = ?").get(id);

      return row === undefined ? null : messageOf(MessageRow.parse(row));
    },
    listMessages(threadId) {
      return db
        .prepare("SELECT * FROM messages WHERE thread_id = ? ORDER BY seq")
        .all(threadId)
        .map((row) => messageOf(MessageRow.parse(row)));
    },
    createRun(run, worktree) {
      db.prepare(RUN_SQL).run(runParams(run, worktree));
    },
    getRun(id) {
      const row = db.prepare("SELECT * FROM runs WHERE id = ?").get(id);

      return row === undefined ? null : runOf(RunRow.parse(row));
    },
    updateRun(id, patch) {
      const current = store.getRun(id);

      if (!current) return null;
      const next = { ...current, ...patch };
      db.prepare(RUN_SQL).run(runParams(next, store.worktreeOf(id)));

      return next;
    },
    listRuns(threadId) {
      return db
        .prepare("SELECT * FROM runs WHERE thread_id = ? ORDER BY seq")
        .all(threadId)
        .map((row) => runOf(RunRow.parse(row)));
    },
    runsWithStatus(statuses) {
      if (!statuses.length) return [];
      const marks = statuses.map(() => "?").join(", ");

      return db
        .prepare(`SELECT * FROM runs WHERE status IN (${marks}) ORDER BY seq`)
        .all(...statuses)
        .map((row) => runOf(RunRow.parse(row)));
    },
    worktreeOf(runId) {
      const row = z
        .object({ worktree: z.string().nullable() })
        .nullish()
        .parse(db.prepare("SELECT worktree FROM runs WHERE id = ?").get(runId));

      return row?.worktree ?? null;
    },
    setWorktree(runId, worktree) {
      db.prepare("UPDATE runs SET worktree = ? WHERE id = ?").run(worktree, runId);
    },
    getSession(threadId, provider) {
      const row = z
        .object({ session_id: z.string() })
        .nullish()
        .parse(
          db
            .prepare("SELECT session_id FROM thread_sessions WHERE thread_id = ? AND provider = ?")
            .get(threadId, provider),
        );

      return row?.session_id ?? null;
    },
    setSession(threadId, provider, sessionId) {
      db.prepare(
        `INSERT INTO thread_sessions (thread_id, provider, session_id) VALUES (?, ?, ?)
        ON CONFLICT(thread_id, provider) DO UPDATE SET session_id = excluded.session_id`,
      ).run(threadId, provider, sessionId);
    },
    getPreference(key, schema) {
      const row = z
        .object({ value: z.string() })
        .nullish()
        .parse(db.prepare("SELECT value FROM preferences WHERE key = ?").get(key));

      return row ? schema.parse(JSON.parse(row.value)) : null;
    },
    setPreference(key, schema, value) {
      db.prepare(
        `INSERT INTO preferences (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ).run(key, JSON.stringify(schema.parse(value)));
    },
    close() {
      db.close();
    },
  };

  return store;
}
