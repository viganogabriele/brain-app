import { z } from "zod";

import { AppTaskSchema, TaskPrioritySchema, type TaskPriority } from "./tasks.ts";

export const ISSUE_DIR = ".brain/issues";

export const ISSUE_TYPES = ["idea", "proposal", "improvement", "feature", "bug"] as const;
export const IssueTypeSchema = z.enum(ISSUE_TYPES);

export type IssueType = z.infer<typeof IssueTypeSchema>;

export const ISSUE_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const IssuePrioritySchema = z.enum(ISSUE_PRIORITIES);

export type IssuePriority = z.infer<typeof IssuePrioritySchema>;

export const ISSUE_STATUSES = ["evaluating", "todo", "in-progress", "done"] as const;
export const IssueStatusSchema = z.enum(ISSUE_STATUSES);

export type IssueStatus = z.infer<typeof IssueStatusSchema>;

export const ISSUE_STAGES = ["evaluating", "actionable", "done"] as const;
export const IssueStageSchema = z.enum(ISSUE_STAGES);

export type IssueStage = z.infer<typeof IssueStageSchema>;

export function issueStage(status: IssueStatus): IssueStage {
  if (status === "evaluating") return "evaluating";

  if (status === "done") return "done";

  return "actionable";
}

export function defaultIssueStatus(type: IssueType): IssueStatus {
  return type === "idea" || type === "proposal" ? "evaluating" : "todo";
}

export function issuePriorityToTaskPriority(priority: IssuePriority): TaskPriority {
  if (priority === "urgent" || priority === "high") return "high";

  if (priority === "low") return "low";

  return "normal";
}

export function isIssuePath(path: string): boolean {
  if (!path.startsWith(`${ISSUE_DIR}/`) || !path.endsWith(".md")) return false;
  const rest = path.slice(ISSUE_DIR.length + 1);
  const segments = rest.split("/");

  if (segments.length < 1 || segments.length > 2) return false;

  return segments.every(
    (segment) =>
      segment !== "" &&
      segment !== "." &&
      segment !== ".." &&
      !segment.startsWith(".") &&
      !segment.includes("\\") &&
      !segment.includes("\0"),
  );
}

export const ProjectIssueSchema = z.object({
  id: z.string().min(1),
  /** Vault-relative POSIX path under `.brain/issues/`. */
  path: z.string().min(1),
  /** Content hash (sha256 hex) used for optimistic concurrency on updates and removal. */
  hash: z.string().min(1),
  /** Vault-relative path of the associated item (e.g. `work/foo/bar.md`). */
  projectPath: z.string().min(1),
  projectSlug: z.string().min(1),
  projectTitle: z.string().min(1),
  projectCollection: z.string().nullable(),
  title: z.string().trim().min(1).max(500),
  description: z.string().max(40_000),
  type: IssueTypeSchema,
  priority: IssuePrioritySchema,
  status: IssueStatusSchema,
  archived: z.boolean(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  taskId: z.string().nullable(),
  private: z.boolean(),
});

export type ProjectIssue = z.infer<typeof ProjectIssueSchema>;

export const IssueCreateInputSchema = z.object({
  projectPath: z.string().trim().min(1),
  title: z.string().trim().min(1).max(500),
  description: z.string().max(40_000).default(""),
  type: IssueTypeSchema.default("idea"),
  priority: IssuePrioritySchema.default("normal"),
  status: IssueStatusSchema.optional(),
});

export type IssueCreateInput = z.infer<typeof IssueCreateInputSchema>;

export const IssueUpdateInputSchema = z.object({
  baseHash: z.string().min(1),
  title: z.string().trim().min(1).max(500).optional(),
  description: z.string().max(40_000).optional(),
  type: IssueTypeSchema.optional(),
  priority: IssuePrioritySchema.optional(),
  status: IssueStatusSchema.optional(),
  archived: z.boolean().optional(),
});

export type IssueUpdateInput = z.infer<typeof IssueUpdateInputSchema>;

export const IssueRemoveInputSchema = z.object({
  baseHash: z.string().min(1),
});

export type IssueRemoveInput = z.infer<typeof IssueRemoveInputSchema>;

export const IssueConvertToTaskInputSchema = z.object({
  baseHash: z.string().min(1),
  title: z.string().trim().min(1).max(500).optional(),
  notes: z.string().max(20_000).optional(),
  due: z.iso.date().nullable().optional(),
  priority: TaskPrioritySchema.optional(),
  listId: z.string().min(1).nullable().optional(),
});

export type IssueConvertToTaskInput = z.infer<typeof IssueConvertToTaskInputSchema>;

export const IssueConvertToTaskResultSchema = z.object({
  issue: ProjectIssueSchema,
  task: AppTaskSchema,
});

export type IssueConvertToTaskResult = z.infer<typeof IssueConvertToTaskResultSchema>;
