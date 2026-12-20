import { z } from "zod";

export const TaskPrioritySchema = z.enum(["normal", "high", "low"]);

const attachments = z
  .array(
    z
      .string()
      .max(512)
      .regex(/^(?!\/)(?!.*\/\/)(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\\0]+\.md$/),
  )
  .max(100)
  .optional();

export const TaskInputSchema = z.object({
  attachments,
  title: z.string().trim().min(1).max(500),
  notes: z.string().max(20_000).default(""),
  due: z.iso.date().nullable().default(null),
  priority: TaskPrioritySchema.default("normal"),
  listId: z.string().min(1).nullable().default(null),
});

export const AppTaskSchema = TaskInputSchema.extend({
  id: z.string(),
  done: z.boolean(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  sourcePath: z.string().nullable(),
});

// Zod applies defaults inside optional fields, so the update schema must not
// inherit them: a done-only patch would otherwise clear notes, due and priority.
export const TaskUpdateSchema = z.object({
  attachments,
  title: z.string().trim().min(1).max(500).optional(),
  notes: z.string().max(20_000).optional(),
  due: z.iso.date().nullable().optional(),
  priority: TaskPrioritySchema.optional(),
  done: z.boolean().optional(),
  listId: z.string().min(1).nullable().optional(),
  version: z.number().int().min(1),
});

export type AppTask = z.infer<typeof AppTaskSchema>;

export type TaskInput = z.infer<typeof TaskInputSchema>;

export type TaskUpdate = z.infer<typeof TaskUpdateSchema>;

export type TaskPriority = z.infer<typeof TaskPrioritySchema>;

export const TaskListInputSchema = z.object({ name: z.string().trim().min(1).max(100) });
export const TaskListSchema = TaskListInputSchema.extend({ id: z.string(), createdAt: z.string() });

export type TaskListInput = z.infer<typeof TaskListInputSchema>;

export type TaskList = z.infer<typeof TaskListSchema>;
