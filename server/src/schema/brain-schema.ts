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
  ignore: z.array(z.string()).optional(),
  private: z.array(z.string()).optional(),
  readonly: z.array(z.string()).optional(),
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

export function rulesOf(schema: BrainSchema | null): VaultRules {
  return {
    ignore: schema?.ignore ?? [],
    private: schema?.private ?? [],
    readonly: schema?.readonly ?? [],
  };
}
