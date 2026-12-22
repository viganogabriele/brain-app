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

/** What the owner sees about a shared task. The link itself is only returned when it is asked for. */
export const TaskShareSchema = z.object({
  person: z.string(),
  /** The guest marked the task as in progress. Whether it is finished is the task's own `done`. */
  started: z.boolean(),
  note: z.string(),
  answeredAt: z.string().nullable(),
  withNotes: z.boolean(),
  expiresAt: z.string(),
});

export const TaskShareInputSchema = z.object({
  person: z.string().trim().max(80).optional(),
  withNotes: z.boolean().optional(),
});

export const AppTaskSchema = TaskInputSchema.extend({
  id: z.string(),
  done: z.boolean(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  sourcePath: z.string().nullable(),
  /** Made from something private: MCP tokens without private access never see it. */
  private: z.boolean().optional(),
  share: TaskShareSchema.nullish(),
});

export const TaskShareResultSchema = z.object({
  task: AppTaskSchema,
  /** The secret after `/share#`. */
  key: z.string(),
  /** True when an earlier link stopped working because this one replaced it. */
  replaced: z.boolean(),
});

export const GUEST_STATUSES = ["Open", "In progress", "Done"] as const;

/** All a guest can read about the one task their link opens. */
export const GuestTaskSchema = z.object({
  title: z.string(),
  notes: z.string(),
  due: z.string().nullable(),
  status: z.enum(GUEST_STATUSES),
  note: z.string(),
  version: z.number().int(),
  updatedAt: z.string(),
});

export const GuestChangeSchema = z.object({
  status: z.enum(GUEST_STATUSES),
  note: z.string().trim().max(1200),
  version: z.number().int().positive(),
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

export type TaskShare = z.infer<typeof TaskShareSchema>;

export type TaskShareInput = z.infer<typeof TaskShareInputSchema>;

export type TaskShareResult = z.infer<typeof TaskShareResultSchema>;

export type GuestTask = z.infer<typeof GuestTaskSchema>;

export type GuestChange = z.infer<typeof GuestChangeSchema>;

export type TaskInput = z.infer<typeof TaskInputSchema>;

export type TaskUpdate = z.infer<typeof TaskUpdateSchema>;

export type TaskPriority = z.infer<typeof TaskPrioritySchema>;

export const TaskListInputSchema = z.object({ name: z.string().trim().min(1).max(100) });
export const TaskListSchema = TaskListInputSchema.extend({ id: z.string(), createdAt: z.string() });

export type TaskListInput = z.infer<typeof TaskListInputSchema>;

export type TaskList = z.infer<typeof TaskListSchema>;
