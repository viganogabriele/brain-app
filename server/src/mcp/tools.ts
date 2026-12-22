import {
  DocumentContentSchema,
  DocumentRequestSchema,
  IssueCreateInputSchema,
  IssueStatusSchema,
  IssueUpdateInputSchema,
  STUDY_COLORS,
  StudyGoalsSchema,
  StudySessionInputSchema,
  StudySubjectInputSchema,
  TaskInputSchema,
  TaskPrioritySchema,
  TaskUpdateSchema,
  type AppTask,
  type StudySession,
  type StudySubject,
} from "@brain/shared";
import { z } from "zod";

import type { EventHub } from "../events/hub.ts";
import type { VaultIndex, Visibility } from "../index/vault-index.ts";
import { HIDDEN_TITLE } from "../index/visibility.ts";
import type { IssuesService, VisibleIssue } from "../issues/service.ts";
import type { OpsService } from "../ops/service.ts";
import type { StudyStore } from "../study/store.ts";
import type { TaskStore } from "../tasks/store.ts";
import { hasPrivateLines } from "../vault/privacy.ts";

export type JsonScalar = string | number | boolean | null;

export type JsonValue = JsonScalar | JsonValue[] | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
);

export const JsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string(), JsonValueSchema);

export interface McpToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonObject;
  annotations: McpToolAnnotations;
}

export type McpToolCallOutcome =
  | { ok: true; data: JsonObject }
  | { ok: false; code: string; message: string };

export interface McpToolContext {
  visibility: Visibility;
  /** Only the tools that change nothing can be called. */
  readOnly?: boolean;
}

export interface McpToolsDeps {
  index: VaultIndex;
  tasks: TaskStore;
  study: StudyStore;
  ops: OpsService;
  issues: IssuesService;
  hub: EventHub;
}

interface RegisteredTool {
  definition: McpToolDefinition;
  execute(rawArguments: JsonObject, context: McpToolContext): Promise<McpToolCallOutcome>;
}

const AttachmentPathSchema = z
  .string()
  .max(512)
  .regex(/^(?!\/)(?!.*\/\/)(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\\0]+\.md$/);

const AttachmentListSchema = z.array(AttachmentPathSchema).max(100).optional();

const VaultPathSchema = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !value.includes("\\") &&
      !value.includes("\0") &&
      !value.split("/").includes(".."),
    "Invalid vault path",
  );

const EmptyInputSchema = z.object({});

const ManageTaskListInputSchema = z.object({
  action: z.enum(["create", "rename", "delete"]),
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(100).optional(),
});

const ListTasksInputSchema = z.object({
  listId: z.string().min(1).nullable().optional(),
  done: z.boolean().optional(),
  priority: TaskPrioritySchema.optional(),
  attachment: AttachmentPathSchema.optional(),
  query: z.string().trim().max(200).optional(),
});

const UpdateTaskToolInputSchema = TaskUpdateSchema.extend({
  id: z.string().min(1),
  addAttachments: AttachmentListSchema,
  removeAttachments: AttachmentListSchema,
});

const DeleteTaskToolInputSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().min(1),
});

const ListDocumentsInputSchema = z.object({
  category: z.string().trim().min(1).max(80).optional(),
  query: z.string().trim().max(200).optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

const ReadVaultItemInputSchema = z.object({
  path: VaultPathSchema,
});

const UpdateDocumentInputSchema = z.object({
  path: VaultPathSchema,
  baseHash: z.string().min(1),
  content: DocumentContentSchema.refine(
    (value) => !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value),
    "Invalid content",
  ),
});

const AttachDocumentInputSchema = z.object({
  itemPath: VaultPathSchema,
  documentPath: VaultPathSchema,
  baseHash: z
    .string()
    .min(1)
    .nullable()
    .describe("The item's hash as last read; null when it was read as null"),
  action: z.enum(["attach", "detach"]).default("attach"),
});

const SearchVaultInputSchema = z.object({
  query: z.string().trim().max(200).optional(),
  collection: z.string().trim().min(1).max(100).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

const ListIssuesInputSchema = z.object({
  projectPath: VaultPathSchema.optional(),
  status: IssueStatusSchema.optional(),
  includeArchived: z.boolean().default(false),
});

const UpdateIssueToolInputSchema = IssueUpdateInputSchema.extend({
  id: z.string().min(1),
});

const GetStudyInputSchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  subjectId: z.string().min(1).nullable().optional(),
  limit: z.number().int().min(1).max(500).default(50),
});

// The input schemas fill in what is missing; a change must leave it as it was, so the defaults come off.
const subjectFields = StudySubjectInputSchema.shape;

const ManageStudySubjectInputSchema = z.object({
  action: z.enum(["create", "update", "delete"]),
  id: z.string().min(1).optional(),
  name: subjectFields.name.optional(),
  color: subjectFields.color.optional(),
  cfu: subjectFields.cfu.unwrap().optional(),
  weeklyMinutes: subjectFields.weeklyMinutes.unwrap().optional(),
  exams: subjectFields.exams.unwrap().optional(),
  archived: subjectFields.archived.unwrap().optional(),
});

const sessionFields = StudySessionInputSchema.shape;

const ManageStudySessionInputSchema = z.object({
  action: z.enum(["create", "update", "delete"]),
  id: z.string().min(1).optional(),
  subjectId: sessionFields.subjectId.optional(),
  day: sessionFields.day.optional(),
  minutes: sessionFields.minutes.optional(),
  note: sessionFields.note.unwrap().optional(),
});

const SetStudyGoalsInputSchema = StudyGoalsSchema.partial();

const ISSUE_ERROR_CODES = {
  400: "bad-request",
  404: "not-found",
  409: "conflict",
  422: "invalid",
  423: "sync-blocked",
  500: "internal",
} as const;

function toInputJsonSchema(schema: z.ZodType): JsonObject {
  const generated = JsonObjectSchema.parse(
    z.toJSONSchema(schema, { io: "input", target: "draft-2020-12" }),
  );

  const { $schema: _ignored, ...clean } = generated;

  return clean;
}

function okJson(serialized: string): McpToolCallOutcome {
  return { ok: true, data: JsonObjectSchema.parse(JSON.parse(serialized)) };
}

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join(".");

      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

function defineTool<Schema extends z.ZodType>(config: {
  name: string;
  title: string;
  description: string;
  schema: Schema;
  annotations: McpToolAnnotations;
  run: (input: z.infer<Schema>, context: McpToolContext) => Promise<McpToolCallOutcome>;
}): RegisteredTool {
  return {
    definition: {
      name: config.name,
      title: config.title,
      description: config.description,
      inputSchema: toInputJsonSchema(config.schema),
      annotations: config.annotations,
    },
    async execute(rawArguments, context) {
      const parsed = config.schema.safeParse(rawArguments);

      if (!parsed.success) {
        return {
          ok: false,
          code: "invalid-arguments",
          message: `Invalid arguments: ${formatZodIssues(parsed.error)}`,
        };
      }

      return config.run(parsed.data, context);
    },
  };
}

/** A task made from a private item or issue; `hiddenIds` are those of issues this visibility cannot read. */
function isPrivateSourceTask(
  task: AppTask,
  index: VaultIndex,
  visibility: Visibility,
  hiddenIds: Set<string>,
): boolean {
  return (
    !visibility.includePrivate &&
    (task.private === true ||
      hiddenIds.has(task.id) ||
      (task.sourcePath !== null && index.isPrivatePath(task.sourcePath)))
  );
}

/** Whether part of a task's text is hidden, so that writing back what was shown would destroy it. */
function hasWithheldText(task: AppTask, index: VaultIndex, visibility: Visibility): boolean {
  return [task.title, task.notes].some((text) => index.textFor(text, visibility) !== text);
}

/**
 * The hash of a file as a client may know it: null when part of the file is hidden, since the hash of the
 * whole would confirm a guess of that part.
 */
function shownHash(
  item: { path: string; hash: string },
  index: VaultIndex,
  visibility: Visibility,
): string | null {
  return index.isWhole(item.path, visibility) ? item.hash : null;
}

function shownIssue({ withheld, ...issue }: VisibleIssue) {
  return { ...issue, hash: withheld ? null : issue.hash };
}

/** Study text has no private flag of its own, so links to hidden pages and `[private]` lines come off. */
function shownSubject(
  subject: StudySubject | null,
  index: VaultIndex,
  visibility: Visibility,
): StudySubject | null {
  if (subject === null || visibility.includePrivate) return subject;

  return { ...subject, name: index.textFor(subject.name, visibility).trim() || HIDDEN_TITLE };
}

function shownSession(
  session: StudySession | null,
  index: VaultIndex,
  visibility: Visibility,
): StudySession | null {
  if (session === null || visibility.includePrivate) return session;

  return { ...session, note: index.textFor(session.note, visibility) };
}

function sanitizeTask(task: AppTask, index: VaultIndex, visibility: Visibility): AppTask {
  if (visibility.includePrivate) return task;

  const attachments = (task.attachments ?? []).filter((path) => !index.isPrivatePath(path));

  const sourcePath =
    task.sourcePath !== null && index.isPrivatePath(task.sourcePath) ? null : task.sourcePath;

  return {
    ...task,
    title: index.textFor(task.title, visibility).trim() || HIDDEN_TITLE,
    notes: index.textFor(task.notes, visibility),
    attachments,
    sourcePath,
    // Who a task is shared with, and what they answered, is personal.
    share: null,
  };
}

function documentCategory(path: string): string | null {
  const parts = path.split("/");

  return parts.length > 2 ? (parts[1] ?? null) : null;
}

function extractDocumentPath(raw: string, resolvedByRaw: Map<string, string>): string {
  const resolved = resolvedByRaw.get(raw);

  if (resolved) return resolved;

  if (raw.startsWith("[[") && raw.endsWith("]]")) {
    return raw.slice(2, -2);
  }

  return raw;
}

function fail(code: string, message: string): McpToolCallOutcome {
  return { ok: false, code, message };
}

export function createMcpToolRegistry(deps: McpToolsDeps) {
  const { index, tasks, study, ops, issues, hub } = deps;

  const tools: RegisteredTool[] = [
    defineTool({
      name: "list_task_lists",
      title: "List task lists",
      description: "List all task lists with their IDs and names.",
      schema: EmptyInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run() {
        return okJson(JSON.stringify({ lists: tasks.lists() }));
      },
    }),

    defineTool({
      name: "manage_task_list",
      title: "Manage task list",
      description:
        "Create, rename, or delete a task list. Deleting a list keeps its tasks and moves them to no list.",
      schema: ManageTaskListInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input) {
        if (input.action === "create") {
          if (!input.name) return fail("invalid-arguments", "name is required to create a list");
          const created = tasks.saveList(input.name);

          if (created === "duplicate")
            return fail("conflict", "A task list with this name already exists");

          if (!created) return fail("internal", "Could not create task list");
          hub.publish({ type: "tasks" });

          return okJson(JSON.stringify({ list: created }));
        }

        if (input.action === "rename") {
          if (!input.id || !input.name)
            return fail("invalid-arguments", "id and name are required to rename a list");
          const updated = tasks.saveList(input.name, input.id);

          if (updated === "duplicate")
            return fail("conflict", "A task list with this name already exists");

          if (!updated) return fail("not-found", "Task list not found");
          hub.publish({ type: "tasks" });

          return okJson(JSON.stringify({ list: updated }));
        }

        if (!input.id) return fail("invalid-arguments", "id is required to delete a list");

        if (!tasks.removeList(input.id)) return fail("not-found", "Task list not found");
        hub.publish({ type: "tasks" });

        return okJson(JSON.stringify({ removed: true, id: input.id }));
      },
    }),

    defineTool({
      name: "list_tasks",
      title: "List tasks",
      description:
        "List tasks, with optional filters by listId, done status, priority, attached document path, or search query.",
      schema: ListTasksInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run(input, context) {
        if (
          input.attachment &&
          !context.visibility.includePrivate &&
          index.isPrivatePath(input.attachment)
        ) {
          return okJson(JSON.stringify({ tasks: [], total: 0 }));
        }

        const needle = input.query?.toLowerCase();
        const hiddenIds = await issues.hiddenTaskIds(context.visibility);

        const filtered = tasks.list().flatMap((raw) => {
          if (isPrivateSourceTask(raw, index, context.visibility, hiddenIds)) return [];

          const task = sanitizeTask(raw, index, context.visibility);

          if (input.listId !== undefined && task.listId !== input.listId) return [];

          if (input.done !== undefined && task.done !== input.done) return [];

          if (input.priority !== undefined && task.priority !== input.priority) return [];

          if (
            input.attachment !== undefined &&
            !(task.attachments ?? []).includes(input.attachment)
          )
            return [];

          if (needle && !`${task.title}\n${task.notes}`.toLowerCase().includes(needle)) return [];

          return [task];
        });

        return okJson(JSON.stringify({ tasks: filtered, total: filtered.length }));
      },
    }),

    defineTool({
      name: "create_task",
      title: "Create task",
      description:
        "Create a new task with optional notes, due date (YYYY-MM-DD), priority, listId, and vault-relative Markdown document attachments.",
      schema: TaskInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input, context) {
        if (input.listId && !tasks.lists().some((entry) => entry.id === input.listId)) {
          return fail("not-found", "Task list not found");
        }

        const missingAttachment = (input.attachments ?? []).find(
          (path) => !index.item(path, context.visibility),
        );

        if (missingAttachment) {
          return fail("not-found", `Attachment not found: ${missingAttachment}`);
        }

        const created = tasks.create(input);
        hub.publish({ type: "tasks" });

        return okJson(JSON.stringify({ task: sanitizeTask(created, index, context.visibility) }));
      },
    }),

    defineTool({
      name: "update_task",
      title: "Update task",
      description:
        "Update a task (complete/reopen, edit fields, or attach/detach Markdown documents). Requires the current task version for optimistic locking.",
      schema: UpdateTaskToolInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input, context) {
        const { id, addAttachments, removeAttachments, ...patch } = input;

        if (
          patch.attachments !== undefined &&
          (addAttachments !== undefined || removeAttachments !== undefined)
        ) {
          return fail(
            "invalid-arguments",
            "Pass either attachments or addAttachments/removeAttachments, not both",
          );
        }

        if (patch.listId && !tasks.lists().some((entry) => entry.id === patch.listId)) {
          return fail("not-found", "Task list not found");
        }

        const hiddenIds = await issues.hiddenTaskIds(context.visibility);
        const current = tasks.list().find((entry) => entry.id === id);

        if (!current || isPrivateSourceTask(current, index, context.visibility, hiddenIds)) {
          return fail("not-found", "Task not found");
        }

        if (current.version !== patch.version) {
          return fail("conflict", "Task changed elsewhere. Reread it before retrying.");
        }

        if (hasWithheldText(current, index, context.visibility)) {
          return fail(
            "forbidden",
            "This task has text or links hidden from this token and cannot be changed without private access",
          );
        }

        const addedPaths = [...(patch.attachments ?? []), ...(addAttachments ?? [])];
        const missingAttachment = addedPaths.find((path) => !index.item(path, context.visibility));

        if (missingAttachment) {
          return fail("not-found", `Attachment not found: ${missingAttachment}`);
        }

        const hiddenPrivate = context.visibility.includePrivate
          ? []
          : (current.attachments ?? []).filter((path) => index.isPrivatePath(path));

        let nextAttachments = patch.attachments;

        if (patch.attachments !== undefined) {
          nextAttachments = [...new Set([...hiddenPrivate, ...patch.attachments])];

          if (nextAttachments.length > 100) {
            return fail("invalid-arguments", "A task can have at most 100 attachments");
          }
        } else if (addAttachments !== undefined || removeAttachments !== undefined) {
          const hiddenSet = new Set(hiddenPrivate);

          const removeSet = new Set(
            (removeAttachments ?? []).filter((path) => !hiddenSet.has(path)),
          );

          const kept = (current.attachments ?? []).filter((path) => !removeSet.has(path));
          nextAttachments = [...new Set([...kept, ...(addAttachments ?? [])])];

          if (nextAttachments.length > 100) {
            return fail("invalid-arguments", "A task can have at most 100 attachments");
          }
        }

        const nextPatch =
          nextAttachments !== undefined ? { ...patch, attachments: nextAttachments } : patch;

        const updated = tasks.update(id, nextPatch);

        if (updated === null) return fail("not-found", "Task not found");

        if (updated === "conflict") {
          return fail("conflict", "Task changed elsewhere. Reread it before retrying.");
        }

        hub.publish({ type: "tasks" });

        return okJson(JSON.stringify({ task: sanitizeTask(updated, index, context.visibility) }));
      },
    }),

    defineTool({
      name: "delete_task",
      title: "Delete task",
      description:
        "Delete a task by id and current version. Deleting a task keeps any attached vault documents.",
      schema: DeleteTaskToolInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input, context) {
        const hiddenIds = await issues.hiddenTaskIds(context.visibility);
        const current = tasks.list().find((entry) => entry.id === input.id);

        if (!current || isPrivateSourceTask(current, index, context.visibility, hiddenIds)) {
          return fail(
            "conflict",
            "Task changed or was already deleted. Reread before trying again.",
          );
        }

        if (
          !context.visibility.includePrivate &&
          (current.attachments ?? []).some((path) => index.isPrivatePath(path))
        ) {
          return fail(
            "forbidden",
            "This task has private attachments hidden from this token and cannot be deleted without private access",
          );
        }

        if (hasWithheldText(current, index, context.visibility)) {
          return fail(
            "forbidden",
            "This task has text or links hidden from this token and cannot be deleted without private access",
          );
        }

        if (!tasks.remove(input.id, input.version)) {
          return fail(
            "conflict",
            "Task changed or was already deleted. Reread before trying again.",
          );
        }

        hub.publish({ type: "tasks" });

        return okJson(JSON.stringify({ removed: true, id: input.id }));
      },
    }),

    defineTool({
      name: "list_documents",
      title: "List vault documents",
      description:
        "List Markdown documents stored under documents/<category>/<slug>.md, optionally filtered by category or search query.",
      schema: ListDocumentsInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run(input, context) {
        const docs = index
          .graphNodes(context.visibility)
          .filter((node) => node.id.startsWith("documents/"))
          .toSorted(
            (left, right) =>
              (right.modified ?? 0) - (left.modified ?? 0) || left.id.localeCompare(right.id),
          );

        const categories = [
          ...new Set(
            docs.flatMap((node) => {
              const folder = documentCategory(node.id);

              return folder ? [folder] : [];
            }),
          ),
        ].toSorted((left, right) => left.localeCompare(right));

        const categoryNeedle = input.category?.toLowerCase();
        const queryNeedle = input.query?.toLowerCase();

        const filtered = docs.flatMap((node) => {
          const category = documentCategory(node.id);

          if (categoryNeedle && category?.toLowerCase() !== categoryNeedle) return [];

          if (queryNeedle && !`${node.title} ${node.id}`.toLowerCase().includes(queryNeedle))
            return [];

          return [
            {
              path: node.id,
              slug: node.slug,
              title: node.title,
              category,
              modified: node.modified ? new Date(node.modified).toISOString() : null,
              tags: node.tags,
            },
          ];
        });

        return okJson(
          JSON.stringify({
            documents: filtered.slice(0, input.limit),
            categories,
            total: filtered.length,
          }),
        );
      },
    }),

    defineTool({
      name: "read_vault_item",
      title: "Read vault item or document",
      description:
        "Read a vault Markdown file (document, note, or collection item) by vault-relative path. Returns frontmatter fields, body, source, and hash (for baseHash locking). source and hash are null when part of the file, or a link in it, is hidden from this token.",
      schema: ReadVaultItemInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run(input, context) {
        const item = index.item(input.path, context.visibility);

        if (!item) return fail("not-found", "Item not found");

        return okJson(
          JSON.stringify({
            path: item.path,
            slug: item.slug,
            title: item.title,
            collection: item.collection,
            fields: item.fields,
            body: item.body,
            source: item.source,
            hash: shownHash(item, index, context.visibility),
            readonly: item.readonly,
            private: item.private,
            linked: item.linked.map((entry) => ({
              path: entry.item.path,
              title: entry.item.title,
              collection: entry.item.collection,
              outgoing: entry.outgoing,
              incoming: entry.incoming,
            })),
          }),
        );
      },
    }),

    defineTool({
      name: "create_document",
      title: "Create vault document",
      description:
        "Create a new Markdown document under documents/<category>/<slug>.md and commit it to the vault git repository with an agent: commit message. Without private access the category must be one that list_documents returns, and the file name gets a random suffix, so use the path in the result.",
      schema: DocumentRequestSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input, context) {
        const outcome = await ops.createDocument(input, context.visibility);

        if (!outcome.ok) return fail(outcome.error.code, outcome.error.message);

        return okJson(
          JSON.stringify({
            path: outcome.result.path,
            commit: outcome.result.commit,
            hash: outcome.result.hash,
          }),
        );
      },
    }),

    defineTool({
      name: "update_document",
      title: "Update vault document",
      description:
        "Replace the Markdown source of an existing document under documents/ using its current baseHash for optimistic locking.",
      schema: UpdateDocumentInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input, context) {
        if (!input.path.startsWith("documents/") || !input.path.endsWith(".md")) {
          return fail("forbidden", "update_document only edits Markdown files inside documents/");
        }

        // Before the hash, so that comparing it does not tell whether the hidden part was guessed.
        if (
          index.item(input.path, context.visibility) &&
          !index.isWhole(input.path, context.visibility)
        ) {
          return fail(
            "invalid",
            "This document has text or links hidden from this token and cannot be replaced without private access",
          );
        }

        const outcome = await ops.writeSource(
          { path: input.path, baseHash: input.baseHash, content: input.content },
          context.visibility,
        );

        if (!outcome.ok) return fail(outcome.error.code, outcome.error.message);

        return okJson(
          JSON.stringify({
            path: outcome.result.path,
            commit: outcome.result.commit,
            hash: outcome.result.hash,
          }),
        );
      },
    }),

    defineTool({
      name: "attach_document_to_item",
      title: "Attach or detach document on vault item",
      description:
        "Attach or detach a vault document in a vault item's brain_documents frontmatter list using its current baseHash.",
      schema: AttachDocumentInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run(input, context) {
        const item = index.item(input.itemPath, context.visibility);

        if (!item) return fail("not-found", "Target item not found");

        if (shownHash(item, index, context.visibility) !== input.baseHash) {
          return fail(
            "conflict",
            "The file changed since it was read. Read it again and pass the hash it has now, or null.",
          );
        }

        if (input.action === "attach" && !index.item(input.documentPath, context.visibility)) {
          return fail("not-found", "Document not found");
        }

        // Read the unredacted frontmatter internally so hidden private entries in `brain_documents`
        // are preserved verbatim instead of being overwritten with redacted placeholders (`…`).
        const fullItem = index.item(input.itemPath, { includePrivate: true });
        const fullFile = index.file(input.itemPath);

        if (!fullItem || !fullFile) return fail("not-found", "Target item not found");

        const fmEntry = fullFile.frontmatter.entries.find(
          (entry) => entry.key === "brain_documents",
        );

        if (
          !context.visibility.includePrivate &&
          fmEntry &&
          hasPrivateLines(fullFile.content.slice(fmEntry.range.start, fmEntry.range.end))
        ) {
          return fail(
            "invalid",
            "brain_documents contains private lines that cannot be edited with this token",
          );
        }

        const rawField = fullItem.fields.brain_documents;
        const parsedLinks = z.array(z.string()).safeParse(rawField ?? []);

        if (!parsedLinks.success) {
          return fail("invalid", "brain_documents frontmatter field is not a string list");
        }

        const resolvedByRaw = new Map(
          fullItem.links.flatMap((ref) =>
            ref.field === "brain_documents" && ref.resolved
              ? [[ref.raw, ref.resolved] as const]
              : [],
          ),
        );

        const seen = new Set<string>();
        const currentEntries: Array<{ raw: string; path: string; isHidden: boolean }> = [];

        for (const raw of parsedLinks.data) {
          const docPath = extractDocumentPath(raw, resolvedByRaw);

          if (seen.has(docPath)) continue;
          seen.add(docPath);
          currentEntries.push({
            raw,
            path: docPath,
            // Also a link to a page that is gone, which only its raw text tells.
            isHidden:
              !context.visibility.includePrivate &&
              (index.isPrivatePath(docPath) || index.textFor(raw, context.visibility) !== raw),
          });
        }

        const nextEntries =
          input.action === "attach"
            ? currentEntries.some((entry) => entry.path === input.documentPath)
              ? currentEntries
              : [
                  ...currentEntries,
                  {
                    raw: `[[${input.documentPath}]]`,
                    path: input.documentPath,
                    isHidden: false,
                  },
                ]
            : currentEntries.filter((entry) => entry.isHidden || entry.path !== input.documentPath);

        const visibleDocuments = nextEntries
          .filter((entry) => !entry.isHidden)
          .map((entry) => entry.path);

        if (
          nextEntries.length === currentEntries.length &&
          nextEntries.every((entry, idx) => entry.path === currentEntries[idx]?.path)
        ) {
          return okJson(
            JSON.stringify({
              path: item.path,
              commit: null,
              hash: input.baseHash,
              documents: visibleDocuments,
              unchanged: true,
            }),
          );
        }

        const outcome = await ops.setField(
          {
            path: item.path,
            key: "brain_documents",
            baseHash: item.hash,
            value: nextEntries.map((entry) => (entry.isHidden ? entry.raw : `[[${entry.path}]]`)),
          },
          context.visibility,
        );

        if (!outcome.ok) return fail(outcome.error.code, outcome.error.message);

        return okJson(
          JSON.stringify({
            path: outcome.result.path,
            commit: outcome.result.commit,
            hash: index.isWhole(item.path, context.visibility) ? outcome.result.hash : null,
            documents: visibleDocuments,
            unchanged: false,
          }),
        );
      },
    }),

    defineTool({
      name: "search_vault",
      title: "Search or browse vault",
      description:
        "Full-text search across visible vault items. Omit query and pass collection to list items in a collection; omit both to list available collections.",
      schema: SearchVaultInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run(input, context) {
        if (input.query) {
          const rawResults = index.search(
            input.query,
            input.collection ? Math.min(input.limit * 3, 100) : input.limit,
            context.visibility,
          );

          const results = input.collection
            ? rawResults
                .filter((entry) => entry.collection === input.collection)
                .slice(0, input.limit)
            : rawResults;

          return okJson(JSON.stringify({ results, total: results.length }));
        }

        if (input.collection) {
          const collectionItems = index.items(input.collection, context.visibility);

          if (
            collectionItems === null ||
            (collectionItems.length === 0 && !context.visibility.includePrivate)
          )
            return fail("not-found", "Collection not found");

          return okJson(
            JSON.stringify({
              items: collectionItems.slice(0, input.limit).map((item) => ({
                path: item.path,
                slug: item.slug,
                title: item.title,
                collection: item.collection,
                fields: item.fields,
                hash: shownHash(item, index, context.visibility),
                readonly: item.readonly,
              })),
              total: collectionItems.length,
            }),
          );
        }

        // An empty collection looks like one with only private items, so neither is named without access.
        const collections = index.collections(context.visibility).flatMap((collection) =>
          collection.count === 0 && !context.visibility.includePrivate
            ? []
            : [
                {
                  name: collection.name,
                  label: collection.label,
                  folder: collection.folder,
                  count: collection.count,
                },
              ],
        );

        return okJson(JSON.stringify({ collections }));
      },
    }),

    defineTool({
      name: "list_issues",
      title: "List internal issues",
      description:
        "List internal vault issues (.brain/issues/), optionally filtered by target projectPath, status, or archived state.",
      schema: ListIssuesInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run(input, context) {
        const all = await issues.list(context.visibility, input.projectPath);

        const filtered = all.filter((entry) => {
          if (!input.includeArchived && entry.archived) return false;

          if (input.status !== undefined && entry.status !== input.status) return false;

          return true;
        });

        return okJson(JSON.stringify({ issues: filtered.map(shownIssue), total: filtered.length }));
      },
    }),

    defineTool({
      name: "create_issue",
      title: "Create internal issue",
      description:
        "Create an internal issue linked to a vault item path (.brain/issues/) and commit it with an agent: commit message.",
      schema: IssueCreateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input, context) {
        const outcome = await issues.create(input, context.visibility);

        if (!outcome.ok) return fail(ISSUE_ERROR_CODES[outcome.status], outcome.message);

        return okJson(JSON.stringify({ issue: shownIssue(outcome.data) }));
      },
    }),

    defineTool({
      name: "update_issue",
      title: "Update internal issue",
      description:
        "Update an internal vault issue's title, description, type, priority, status, or archived state using its current baseHash.",
      schema: UpdateIssueToolInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input, context) {
        const { id, ...patch } = input;
        const outcome = await issues.update(id, patch, context.visibility);

        if (!outcome.ok) return fail(ISSUE_ERROR_CODES[outcome.status], outcome.message);

        return okJson(JSON.stringify({ issue: shownIssue(outcome.data) }));
      },
    }),

    defineTool({
      name: "get_study",
      title: "Read study tracking",
      description:
        "Read study tracking: today's date, subjects (with exam dates and weekly goals), overall goals, the running timer, and the recorded sessions, newest day first. Filter sessions by day range (from/to, inclusive) and subjectId (null for sessions without a subject). total and totalMinutes cover every matching session, also those beyond limit.",
      schema: GetStudyInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run(input, context) {
        const { sessions, clock, ...state } = study.state();

        const matching = sessions.filter(
          (session) =>
            (input.from === undefined || session.day >= input.from) &&
            (input.to === undefined || session.day <= input.to) &&
            (input.subjectId === undefined || session.subjectId === input.subjectId),
        );

        return okJson(
          JSON.stringify({
            ...state,
            subjects: state.subjects.map((subject) =>
              shownSubject(subject, index, context.visibility),
            ),
            timer: clock.timer,
            sessions: matching
              .slice(0, input.limit)
              .map((session) => shownSession(session, index, context.visibility)),
            total: matching.length,
            totalMinutes: matching.reduce((sum, session) => sum + session.minutes, 0),
          }),
        );
      },
    }),

    defineTool({
      name: "manage_study_subject",
      title: "Manage study subject",
      description:
        "Create, update, or delete a study subject. An update changes only the fields passed; exams replaces the whole list of exam dates. Deleting keeps the recorded sessions without a subject: to put a finished subject away, set archived instead.",
      schema: ManageStudySubjectInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input, context) {
        const { action, id, ...patch } = input;
        const { subjects } = study.state();

        if (action === "create") {
          if (!patch.name) return fail("invalid-arguments", "name is required to create a subject");

          const color =
            STUDY_COLORS.find((entry) => !subjects.some((subject) => subject.color === entry)) ??
            STUDY_COLORS[0];

          const created = study.saveSubject({ color, ...patch, name: patch.name });
          hub.publish({ type: "study" });

          return okJson(
            JSON.stringify({ subject: shownSubject(created, index, context.visibility) }),
          );
        }

        if (!id) return fail("invalid-arguments", `id is required to ${action} a subject`);
        const current = subjects.find((subject) => subject.id === id);

        if (!current) return fail("not-found", "Subject not found");

        if (action === "delete") {
          study.removeSubject(id);
          hub.publish({ type: "study" });

          return okJson(JSON.stringify({ removed: true, id }));
        }

        if (
          patch.name !== undefined &&
          shownSubject(current, index, context.visibility)?.name !== current.name
        ) {
          return fail(
            "forbidden",
            "This subject's name has hidden parts: it cannot be changed with this key",
          );
        }

        const updated = study.saveSubject({ ...current, ...patch }, id);
        hub.publish({ type: "study" });

        return okJson(
          JSON.stringify({ subject: shownSubject(updated, index, context.visibility) }),
        );
      },
    }),

    defineTool({
      name: "manage_study_session",
      title: "Manage study session",
      description:
        "Record, update, or delete time spent studying. Creating needs minutes; day (YYYY-MM-DD) defaults to today and subjectId to no subject. An update changes only the fields passed. Get subject and session IDs from get_study.",
      schema: ManageStudySessionInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      async run(input, context) {
        const { action, id, ...patch } = input;
        const { subjects, sessions, today } = study.state();

        if (patch.subjectId && !subjects.some((subject) => subject.id === patch.subjectId)) {
          return fail("not-found", "Subject not found");
        }

        if (action === "create") {
          if (patch.minutes === undefined)
            return fail("invalid-arguments", "minutes is required to record a session");

          const created = study.saveSession({
            subjectId: null,
            day: today,
            ...patch,
            minutes: patch.minutes,
            mode: "manual",
          });

          hub.publish({ type: "study" });

          return okJson(
            JSON.stringify({ session: shownSession(created, index, context.visibility) }),
          );
        }

        if (!id) return fail("invalid-arguments", `id is required to ${action} a session`);
        const current = sessions.find((session) => session.id === id);

        if (!current) return fail("not-found", "Session not found");

        if (action === "delete") {
          study.removeSession(id);
          hub.publish({ type: "study" });

          return okJson(JSON.stringify({ removed: true, id }));
        }

        if (
          patch.note !== undefined &&
          shownSession(current, index, context.visibility)?.note !== current.note
        ) {
          return fail(
            "forbidden",
            "This session's note has hidden parts: it cannot be changed with this key",
          );
        }

        const updated = study.saveSession({ ...current, ...patch }, id);
        hub.publish({ type: "study" });

        return okJson(
          JSON.stringify({ session: shownSession(updated, index, context.visibility) }),
        );
      },
    }),

    defineTool({
      name: "set_study_goals",
      title: "Set study goals",
      description:
        "Set the overall daily and weekly study goals in minutes. A goal that is not passed stays as it was. A single subject's weekly goal is set with manage_study_subject.",
      schema: SetStudyGoalsInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run(input) {
        const goals = study.setGoals({ ...study.state().goals, ...input });
        hub.publish({ type: "study" });

        return okJson(JSON.stringify({ goals }));
      },
    }),
  ];

  const byName = new Map(tools.map((tool) => [tool.definition.name, tool]));

  return {
    list(context: McpToolContext): McpToolDefinition[] {
      return tools.flatMap(({ definition }) =>
        context.readOnly && !definition.annotations.readOnlyHint ? [] : [definition],
      );
    },

    has(name: string): boolean {
      return byName.has(name);
    },

    call(
      name: string,
      rawArguments: JsonObject,
      context: McpToolContext,
    ): Promise<McpToolCallOutcome> {
      const tool = byName.get(name);

      if (!tool) {
        return Promise.resolve(fail("unknown-tool", `Unknown tool: ${name}`));
      }

      if (context.readOnly && !tool.definition.annotations.readOnlyHint) {
        return Promise.resolve(fail("forbidden", "This token is read-only"));
      }

      return tool.execute(rawArguments, context);
    },
  };
}

export type McpToolRegistry = ReturnType<typeof createMcpToolRegistry>;
