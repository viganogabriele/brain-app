import { z } from "zod";

import { ProblemSchema } from "./vault.ts";

export const ProviderNameSchema = z.enum(["claude", "codex", "fake"]);

export type ProviderName = z.infer<typeof ProviderNameSchema>;

/** Configured Claude choices, or a model reported by the local Claude Code or Codex installation. */
export const ModelChoiceSchema = z.union([
  z.enum(["default", "deep", "codex"]),
  z.string().regex(/^codex:[a-zA-Z0-9_.-]{1,100}$/),
  z.string().regex(/^claude:claude-[a-z0-9-]{1,100}$/),
]);

export const ChatModelSchema = z.object({
  value: ModelChoiceSchema,
  label: z.string(),
  provider: ProviderNameSchema,
});

export type ModelChoice = z.infer<typeof ModelChoiceSchema>;

export const ToolKindSchema = z.enum(["read", "edit", "write", "search", "check", "other"]);

export type ToolKind = z.infer<typeof ToolKindSchema>;

export const ToolStepSchema = z.object({
  id: z.string(),
  /** Tool name as the provider reports it (`Read`, `Edit`, `command_execution`, …). */
  name: z.string(),
  kind: ToolKindSchema,
  /** One line for the trace, e.g. `read contacts/marta-quiroga.md`. */
  summary: z.string(),
});

export type ToolStep = z.infer<typeof ToolStepSchema>;

/** What a provider yields while it runs (server side; the `agent-providers` contract). */
export const AgentEventSchema = z.discriminatedUnion("type", [
  /** A chunk of assistant text, in order. Chunks concatenate into the reply. */
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("tool"), step: ToolStepSchema }),
  /** The provider's session id, to continue the thread with the same provider. */
  z.object({ type: z.literal("session"), sessionId: z.string() }),
  z.object({ type: z.literal("done") }),
  z.object({
    type: z.literal("error"),
    /** `unavailable` = usage limit, authentication or availability: triggers fallback. */
    kind: z.enum(["unavailable", "other"]),
    message: z.string(),
    /** ISO 8601 time the provider said it resets, when it said so. */
    retryAfter: z.string().nullable(),
  }),
]);

export type AgentEvent = z.infer<typeof AgentEventSchema>;

export const RunStatusSchema = z.enum([
  "queued",
  "running",
  /** Committing, rebasing and checking the worktree. */
  "landing",
  "applied",
  "needs_review",
  "rejected",
  /** Replaced by a follow-up run that continues in the same worktree. */
  "superseded",
  "no_changes",
  "stopped",
  "failed",
]);

export type RunStatus = z.infer<typeof RunStatusSchema>;

export const FileChangeSchema = z.object({
  path: z.string(),
  status: z.enum(["added", "modified", "deleted", "renamed"]),
  oldPath: z.string().nullable(),
  additions: z.number(),
  deletions: z.number(),
});

export type FileChange = z.infer<typeof FileChangeSchema>;

export const ChangeSummarySchema = z.object({
  files: z.array(FileChangeSchema),
  additions: z.number(),
  deletions: z.number(),
  /** Problems present after the change that were not present before it. */
  newProblems: z.array(ProblemSchema),
  /** Why the change needs review; empty when it was applied automatically. */
  reviewReasons: z.array(z.string()),
  /** The commit on the vault's branch once applied. */
  commit: z.string().nullable(),
  /** The revert commit, once undone. */
  undoCommit: z.string().nullable(),
});

export type ChangeSummary = z.infer<typeof ChangeSummarySchema>;

export const RunSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  /** The user message this run answers. */
  messageId: z.string(),
  status: RunStatusSchema,
  provider: ProviderNameSchema,
  /** The model passed to the CLI, or `default` when the CLI's own default was used. */
  model: z.string(),
  /** The needs-review run this one refines (follow-up message), if any. */
  continues: z.string().nullable(),
  /** Set when this run switched provider mid-turn, e.g. `Claude limit reached`. */
  fallbackReason: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  change: ChangeSummarySchema.nullable(),
  error: z.string().nullable(),
});

export type Run = z.infer<typeof RunSchema>;

export const MessageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  /** Vault paths attached as context (user messages). */
  attachments: z.array(z.string()),
  /** For assistant messages: the run that produced it. */
  runId: z.string().nullable(),
  tools: z.array(ToolStepSchema),
  createdAt: z.string(),
});

export type Message = z.infer<typeof MessageSchema>;

export const ThreadSchema = z.object({
  id: z.string(),
  title: z.string(),
  model: ModelChoiceSchema,
  /** Provider the thread is pinned to after a fallback, until `pinnedUntil`. Null = normal order. */
  pinnedProvider: ProviderNameSchema.nullable(),
  pinnedUntil: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type Thread = z.infer<typeof ThreadSchema>;

export const ThreadDetailSchema = z.object({
  thread: ThreadSchema,
  messages: z.array(MessageSchema),
  runs: z.array(RunSchema),
});

export type ThreadDetail = z.infer<typeof ThreadDetailSchema>;

export const FileDiffSchema = z.object({
  path: z.string(),
  /** Unified diff of this file. */
  diff: z.string(),
});

export type FileDiff = z.infer<typeof FileDiffSchema>;
