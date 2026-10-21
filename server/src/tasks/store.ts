import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { z } from "zod";
import {
  AppTaskSchema,
  type AppTask,
  type ItemDetail,
  type TaskInput,
  type TaskUpdate,
} from "@brain/shared";

export function openTaskStore(path: string) {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.exec(`CREATE TABLE IF NOT EXISTS app_tasks (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', due TEXT,
    priority TEXT NOT NULL DEFAULT 'normal', done INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
    sourcePath TEXT UNIQUE
  )`);

  function list(): AppTask[] {
    return db
      .prepare("SELECT * FROM app_tasks ORDER BY done, due IS NULL, due, createdAt DESC")
      .all()
      .map((row) => {
        return AppTaskSchema.extend({
          done: z.union([z.literal(0), z.literal(1)]).transform((value) => value === 1),
        }).parse(row);
      });
  }

  function create(input: TaskInput, sourcePath: string | null = null, completed = false): AppTask {
    const now = new Date().toISOString();

    const task: AppTask = {
      ...input,
      id: randomUUID(),
      done: completed,
      version: 1,
      createdAt: now,
      updatedAt: now,
      sourcePath,
    };

    db.prepare(
      "INSERT INTO app_tasks (id,title,notes,due,priority,done,version,createdAt,updatedAt,sourcePath) VALUES (@id,@title,@notes,@due,@priority,@done,@version,@createdAt,@updatedAt,@sourcePath)",
    ).run({ ...task, done: Number(task.done) });

    return task;
  }

  function update(id: string, patch: TaskUpdate): AppTask | "conflict" | null {
    const current = list().find((task) => task.id === id);

    if (!current) return null;

    if (current.version !== patch.version) return "conflict";

    const next = {
      ...current,
      ...patch,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    };

    const result = db
      .prepare(
        "UPDATE app_tasks SET title=@title,notes=@notes,due=@due,priority=@priority,done=@done,version=@version,updatedAt=@updatedAt WHERE id=@id AND version=@previous",
      )
      .run({ ...next, done: Number(next.done), previous: current.version });

    return result.changes ? next : "conflict";
  }

  function importLegacy(
    items: Pick<ItemDetail, "path" | "title" | "fields" | "body">[],
    doneField: string,
    dueField: string | null,
  ) {
    db.transaction(() => {
      for (const item of items) {
        if (db.prepare("SELECT id FROM app_tasks WHERE sourcePath = ?").get(item.path)) continue;
        const due = z.iso.date().safeParse(dueField ? item.fields[dueField] : null);
        create(
          {
            title: item.title,
            notes: item.body.replace(/^\s*# [^\n]*\n/, "").trim(),
            due: due.success ? due.data : null,
            priority: "normal",
          },
          item.path,
          item.fields[doneField] === true,
        );
      }
    })();
  }

  return { list, create, update, importLegacy, close: () => db.close() };
}

export type TaskStore = ReturnType<typeof openTaskStore>;
