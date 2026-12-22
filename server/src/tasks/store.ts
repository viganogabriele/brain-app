import { createHash, randomBytes, randomUUID } from "node:crypto";
import { openAppDatabase } from "../database.ts";
import { z } from "zod";
import {
  AppTaskSchema,
  TaskListSchema,
  TaskShareSchema,
  type TaskList,
  type AppTask,
  type GuestChange,
  type GuestTask,
  type ItemDetail,
  type TaskInput,
  type TaskShareInput,
  type TaskShareResult,
  type TaskUpdate,
} from "@brain/shared";

const flag = z.union([z.literal(0), z.literal(1)]).transform((value) => value === 1);

const storedTask = AppTaskSchema.extend({
  done: flag,
  private: flag,
  attachments: z
    .string()
    .nullable()
    .transform((value) => (value ? JSON.parse(value) : []))
    .pipe(AppTaskSchema.shape.attachments),
});

const storedShare = TaskShareSchema.extend({
  taskId: z.string(),
  started: flag,
  withNotes: flag,
  key: z.string().nullable(),
});

/** How long a link works after it was last copied. */
const SHARE_MS = 30 * 86_400_000;

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

export function openTaskStore(path: string) {
  const db = openAppDatabase(path);

  function shares() {
    return new Map(
      db
        .prepare("SELECT * FROM task_shares")
        .all()
        .map((row) => {
          const stored = storedShare.parse(row);

          return [stored.taskId, stored] as const;
        }),
    );
  }

  function find(id: string): AppTask | null {
    const row = db.prepare("SELECT * FROM app_tasks WHERE id = ?").get(id);

    if (!row) return null;
    const stored = shares().get(id);

    return { ...storedTask.parse(row), share: stored ? TaskShareSchema.parse(stored) : null };
  }

  /** Creates the link of a task, or returns the one it has with a fresh expiry. */
  function share(id: string, input: TaskShareInput): TaskShareResult | null {
    return db.transaction(() => {
      if (!find(id)) return null;
      const current = shares().get(id);
      const key = current?.key ?? randomBytes(32).toString("hex");

      db.prepare(
        `INSERT INTO task_shares (taskId, person, withNotes, key, keyHash, expiresAt)
         VALUES (@taskId, @person, @withNotes, @key, @keyHash, @expiresAt)
         ON CONFLICT (taskId) DO UPDATE SET person = @person, withNotes = @withNotes, key = @key,
           keyHash = @keyHash, expiresAt = @expiresAt`,
      ).run({
        taskId: id,
        person: input.person ?? current?.person ?? "",
        withNotes: Number(input.withNotes ?? current?.withNotes ?? false),
        key,
        keyHash: hashKey(key),
        expiresAt: new Date(Date.now() + SHARE_MS).toISOString(),
      });
      const task = find(id);

      return task && { task, key, replaced: current !== undefined && current.key === null };
    })();
  }

  function unshare(id: string): AppTask | null {
    db.prepare("DELETE FROM task_shares WHERE taskId = ?").run(id);

    return find(id);
  }

  /** The one task a guest's link opens, after applying their change if they sent one. */
  function guest(key: string, change?: GuestChange): GuestTask | "conflict" | null {
    return db.transaction(() => {
      const found = z
        .object({ taskId: z.string() })
        .safeParse(
          db
            .prepare("SELECT taskId FROM task_shares WHERE keyHash = ? AND expiresAt > ?")
            .get(hashKey(key), new Date().toISOString()),
        );

      if (!found.success) return null;
      const { taskId } = found.data;

      if (change) {
        const now = new Date().toISOString();

        const saved = db
          .prepare(
            "UPDATE app_tasks SET done = ?, version = version + 1, updatedAt = ? WHERE id = ? AND version = ?",
          )
          .run(Number(change.status === "Done"), now, taskId, change.version);

        if (!saved.changes) return "conflict";
        db.prepare(
          "UPDATE task_shares SET started = ?, note = ?, answeredAt = ? WHERE taskId = ?",
        ).run(Number(change.status === "In progress"), change.note, now, taskId);
      }

      const task = find(taskId);

      if (!task?.share) return null;

      return {
        title: task.title,
        notes: task.share.withNotes ? task.notes : "",
        due: task.due,
        status: task.done ? "Done" : task.share.started ? "In progress" : "Open",
        note: task.share.note,
        version: task.version,
        updatedAt: task.updatedAt,
      } satisfies GuestTask;
    })();
  }

  function lists(): TaskList[] {
    return db
      .prepare("SELECT * FROM task_lists ORDER BY createdAt, rowid")
      .all()
      .map((row) => TaskListSchema.parse(row));
  }

  function saveList(name: string, id?: string): TaskList | "duplicate" | null {
    if (lists().some((entry) => entry.id !== id && entry.name.toLowerCase() === name.toLowerCase()))
      return "duplicate";

    if (id) {
      if (!db.prepare("UPDATE task_lists SET name = ? WHERE id = ?").run(name, id).changes)
        return null;

      return lists().find((entry) => entry.id === id) ?? null;
    }

    const createdList = { id: randomUUID(), name, createdAt: new Date().toISOString() };
    db.prepare("INSERT INTO task_lists (id,name,createdAt) VALUES (@id,@name,@createdAt)").run(
      createdList,
    );

    return createdList;
  }

  function removeList(id: string): boolean {
    return db.transaction(() => {
      db.prepare(
        "UPDATE app_tasks SET listId = NULL, version = version + 1, updatedAt = ? WHERE listId = ?",
      ).run(new Date().toISOString(), id);

      return db.prepare("DELETE FROM task_lists WHERE id = ?").run(id).changes > 0;
    })();
  }

  function remove(id: string, version: number): boolean {
    return (
      db.prepare("DELETE FROM app_tasks WHERE id = ? AND version = ?").run(id, version).changes > 0
    );
  }

  function list(): AppTask[] {
    const shared = shares();

    return db
      .prepare("SELECT * FROM app_tasks ORDER BY done, due IS NULL, due, createdAt DESC")
      .all()
      .map((row) => {
        const task = storedTask.parse(row);
        const stored = shared.get(task.id);

        return { ...task, share: stored ? TaskShareSchema.parse(stored) : null };
      });
  }

  function create(
    input: TaskInput,
    sourcePath: string | null = null,
    completed = false,
    isPrivate = false,
  ): AppTask {
    const now = new Date().toISOString();

    const task: AppTask = {
      ...input,
      attachments: [...new Set(input.attachments ?? [])],
      id: randomUUID(),
      done: completed,
      version: 1,
      createdAt: now,
      updatedAt: now,
      sourcePath,
      private: isPrivate,
      share: null,
    };

    db.prepare(
      "INSERT INTO app_tasks (id,title,notes,due,priority,done,version,createdAt,updatedAt,sourcePath,private,listId,attachments) VALUES (@id,@title,@notes,@due,@priority,@done,@version,@createdAt,@updatedAt,@sourcePath,@private,@listId,@attachments)",
    ).run({
      ...task,
      attachments: JSON.stringify(task.attachments),
      done: Number(task.done),
      private: Number(isPrivate),
    });

    return task;
  }

  function update(id: string, patch: TaskUpdate): AppTask | "conflict" | null {
    const current = find(id);

    if (!current) return null;

    if (current.version !== patch.version) return "conflict";

    const next: AppTask = {
      ...current,
      ...patch,
      attachments:
        patch.attachments !== undefined
          ? [...new Set(patch.attachments)]
          : (current.attachments ?? []),
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    };

    const result = db
      .prepare(
        "UPDATE app_tasks SET attachments=@attachments,title=@title,notes=@notes,due=@due,priority=@priority,listId=@listId,done=@done,version=@version,updatedAt=@updatedAt WHERE id=@id AND version=@previous",
      )
      .run({
        ...next,
        attachments: JSON.stringify(next.attachments),
        done: Number(next.done),
        private: Number(next.private),
        previous: current.version,
      });

    return result.changes ? next : "conflict";
  }

  /** For good: only clients with private access see these tasks from now on. */
  function markPrivate(ids: Iterable<string>) {
    const mark = db.prepare("UPDATE app_tasks SET private = 1 WHERE id = ?");

    db.transaction(() => {
      for (const id of ids) mark.run(id);
    })();
  }

  function importLegacy(
    items: Pick<ItemDetail, "path" | "title" | "fields" | "body">[],
    doneField: string,
    dueField: string | null,
  ) {
    db.transaction(() => {
      for (const item of items) {
        if (
          !db.prepare("INSERT OR IGNORE INTO legacy_task_imports VALUES (?)").run(item.path).changes
        )
          continue;
        const due = z.iso.date().safeParse(dueField ? item.fields[dueField] : null);
        create(
          {
            title: item.title,
            notes: item.body.replace(/^\s*# [^\n]*\n/, "").trim(),
            due: due.success ? due.data : null,
            priority: "normal",
            listId: null,
          },
          item.path,
          item.fields[doneField] === true,
        );
      }
    })();
  }

  return {
    list,
    create,
    update,
    remove,
    share,
    unshare,
    guest,
    lists,
    saveList,
    removeList,
    markPrivate,
    importLegacy,
    close: () => db.close(),
  };
}

export type TaskStore = ReturnType<typeof openTaskStore>;
