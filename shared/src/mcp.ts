import { z } from "zod";

export const MCP_TOKEN_PREFIX = "brain_mcp_";

export const McpTokenSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string(),
  allowPrivate: z.boolean(),
  /** The token can only call tools that change nothing. */
  readOnly: z.boolean(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
});

export type McpTokenSummary = z.infer<typeof McpTokenSummarySchema>;

export const McpTokenCreateInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  allowPrivate: z.boolean().default(false),
  readOnly: z.boolean().optional(),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});

export type McpTokenCreateInput = z.infer<typeof McpTokenCreateInputSchema>;

export const McpTokenCreateResultSchema = z.object({
  token: z.string(),
  record: McpTokenSummarySchema,
});

export type McpTokenCreateResult = z.infer<typeof McpTokenCreateResultSchema>;

export const McpTokenActionResultSchema = z.object({
  ok: z.literal(true),
});

export type McpTokenActionResult = z.infer<typeof McpTokenActionResultSchema>;
