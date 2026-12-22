import { FieldTypeSchema, StaleRuleSchema, viewOptions } from "@brain/shared";
import { z } from "zod";

import type { VaultRules } from "../vault/types.ts";

const FieldSchema = z.object({
  type: FieldTypeSchema.optional(),
  values: z.array(z.string()).optional(),
  required: z.boolean().optional(),
  stale_after_days: StaleRuleSchema.optional(),
  alias: z.boolean().optional(),
  agenda: z.boolean().optional(),
});

const SchemaViewSchema = z.discriminatedUnion("type", [
  z.object({ ...viewOptions, type: z.literal("table"), sort: z.string().optional() }),
  z.object({ ...viewOptions, type: z.literal("board"), group_by: z.string().optional() }),
  z.object({ ...viewOptions, type: z.literal("calendar"), field: z.string().optional() }),
]);

const CollectionSchema = z.object({
  folder: z.string().optional(),
  label: z.string().optional(),
  icon: z.string().optional(),
  color: z.string().optional(),
  title: z.string().optional(),
  summary: z.array(z.string()).optional(),
  fields: z.record(z.string(), FieldSchema).optional(),
  done: z.string().optional(),
  issues: z.boolean().optional(),
  views: z.array(SchemaViewSchema).optional(),
});

export type CollectionDeclaration = z.infer<typeof CollectionSchema>;

/** picomatch throws on a glob longer than 65,536 characters. */
const GlobsSchema = z.array(z.string().max(1000));

export interface BrainSchema {
  collections?: Record<string, CollectionDeclaration>;
  order?: string[];
  ignore?: string[];
  private?: string[];
  readonly?: string[];
  check?: string;
  delegations?: string | string[];
}

export const BrainSchemaSchema: z.ZodType<BrainSchema> = z.object({
  collections: z.record(z.string(), CollectionSchema).optional(),
  order: z.array(z.string()).optional(),
  ignore: GlobsSchema.optional(),
  private: GlobsSchema.optional(),
  readonly: GlobsSchema.optional(),
  check: z.string().optional(),
  delegations: z.union([z.string(), z.array(z.string())]).optional(),
});

export interface BrainSchemaResult {
  schema: BrainSchema | null;
  error: string | null;
}

export function parseBrainSchema(text: string | null): BrainSchemaResult {
  if (text === null) {
    return { schema: null, error: null };
  }

  try {
    const result = BrainSchemaSchema.safeParse(JSON.parse(text));

    if (!result.success) {
      const issue = result.error.issues[0];

      return {
        schema: null,
        error: `${issue?.path.join(".")}: ${issue?.message}`.replace(/[\r\n]+/g, " "),
      };
    }

    return { schema: result.data, error: null };
  } catch (error) {
    return {
      schema: null,
      error: (error instanceof Error ? error.message : "Invalid JSON").replace(/[\r\n]+/g, " "),
    };
  }
}

const RulesSchema = z.object({
  ignore: GlobsSchema.default([]),
  private: GlobsSchema.default([]),
  readonly: GlobsSchema.default([]),
});

/** What holds while nobody knows which files are private: all of them are, and none can be written. */
export const LOCKED_RULES: VaultRules = { ignore: [], private: ["**"], readonly: ["**"] };

/**
 * The glob lists on their own, so that a mistake anywhere else in the schema does not make private files
 * public. Null when they cannot be read.
 */
export function parseVaultRules(text: string | null): VaultRules | null {
  if (text === null) return rulesOf(null);

  try {
    return RulesSchema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

export function rulesOf(schema: BrainSchema | null): VaultRules {
  return {
    ignore: schema?.ignore ?? [],
    private: schema?.private ?? [],
    readonly: schema?.readonly ?? [],
  };
}
