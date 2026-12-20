import { randomUUID } from "node:crypto";
import { openAppDatabase } from "../database.ts";
import { z } from "zod";
import {
  AppTaskSchema,
  TaskListSchema,
  type TaskList,
  type AppTask,
  type ItemDetail,
  type TaskInput,
  type TaskUpdate,
} from "@brain/shared";

const storedTask = AppTaskSchema.extend({
  done: z.union([z.literal(0), z.literal(1)]).transform((value) => value === 1),
  attachments: z
    .string()
    .nullable()
    .transform((value) => (value ? JSON.parse(value) : []))
    .pipe(AppTaskSchema.shape.attachments),
});

export function openTaskStore(path: string) {
  const db = openAppDatabase(path);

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
    return db
      .prepare("SELECT * FROM app_tasks ORDER BY done, due IS NULL, due, createdAt DESC")
      .all()
      .map((row) => {
        return storedTask.parse(row);
      });
  }

  function create(input: TaskInput, sourcePath: string | null = null, completed = false): AppTask {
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
    };

    db.prepare(
      "INSERT INTO app_tasks (id,title,notes,due,priority,done,version,createdAt,updatedAt,sourcePath,listId,attachments) VALUES (@id,@title,@notes,@due,@priority,@done,@version,@createdAt,@updatedAt,@sourcePath,@listId,@attachments)",
    ).run({
      ...task,
      attachments: JSON.stringify(task.attachments),
      done: Number(task.done),
    });

    return task;
  }

  function update(id: string, patch: TaskUpdate): AppTask | "conflict" | null {
    const row = db.prepare("SELECT * FROM app_tasks WHERE id = ?").get(id);

    const current = row ? storedTask.parse(row) : null;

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
        previous: current.version,
      });

    return result.changes ? next : "conflict";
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
    lists,
    saveList,
    removeList,
    importLegacy,
    close: () => db.close(),
  };
}

export type TaskStore = ReturnType<typeof openTaskStore>;
