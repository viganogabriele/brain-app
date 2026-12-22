import { z } from "zod";

/** Collection colours, in the order they are assigned when the schema names none (SPEC §5.9). */
export const PALETTE = ["teal", "blue", "violet", "pink", "amber", "lime"] as const;

export const PaletteColorSchema = z.enum([...PALETTE, "white"]);

export type PaletteColor = z.infer<typeof PaletteColorSchema>;

export const FieldTypeSchema = z.enum([
  "text",
  "number",
  "boolean",
  "date",
  "enum",
  "link",
  "list",
]);

export type FieldType = z.infer<typeof FieldTypeSchema>;

export const ScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export type Scalar = z.infer<typeof ScalarSchema>;

/**
 * A frontmatter value as the API sends it. Dates stay strings exactly as written (`2026`, `2026-05`,
 * `2026-05-02`). Nested objects and lists of objects are not editable: they travel as `{ raw }`, the YAML
 * text of the value.
 */
export const FieldValueSchema = z.union([
  ScalarSchema,
  z.array(ScalarSchema),
  z.object({ raw: z.string() }),
]);

export type FieldValue = z.infer<typeof FieldValueSchema>;

export const FieldsSchema = z.record(z.string(), FieldValueSchema);

export type Fields = z.infer<typeof FieldsSchema>;

export function isDays(value: number | string | undefined | { by: string }): value is number {
  return typeof value === "number";
}

export function isFieldString(value: FieldValue | undefined): value is string {
  return typeof value === "string";
}

export const StaleRuleSchema = z.union([
  z.number().nonnegative(),
  z
    .object({ by: z.string().min(1) })
    .catchall(z.union([z.number().nonnegative(), z.string()]))
    .refine((rule) => Object.entries(rule).every(([key, value]) => key === "by" || isDays(value))),
]);

export function staleDays(rule: z.infer<typeof StaleRuleSchema> | null, fields: Fields) {
  if (rule === null || isDays(rule)) return rule;
  const key = fields[rule.by];
  const days = isFieldString(key) ? rule[key] : undefined;

  return isDays(days) ? days : null;
}

export const FilterSchema = z.object({
  field: z.string().min(1),
  op: z.enum(["is", "not", "any", "contains", "empty"]),
  values: z.array(z.string()).default([]),
});

export type Filter = z.infer<typeof FilterSchema>;

export const viewOptions = {
  label: z.string().trim().min(1).optional(),
  filter: z.array(FilterSchema).optional(),
};

export const FieldDefSchema = z.object({
  name: z.string(),
  type: FieldTypeSchema,
  /** Allowed values of an enum, in display order. Null unless `type` is `enum`. */
  values: z.array(z.string()).nullable(),
  required: z.boolean(),
  staleAfterDays: StaleRuleSchema.nullable(),
  alias: z.boolean().optional(),
  /** Whether a date field feeds Today and the calendar. */
  agenda: z.boolean(),
  /** True when `.brain/schema.json` declares the field, false when it was only inferred. */
  declared: z.boolean(),
});

export type FieldDef = z.infer<typeof FieldDefSchema>;

export const ViewSchema = z.discriminatedUnion("type", [
  z.object({ ...viewOptions, type: z.literal("table"), sort: z.string().nullable() }),
  z.object({ ...viewOptions, type: z.literal("board"), groupBy: z.string() }),
  z.object({ ...viewOptions, type: z.literal("calendar"), field: z.string() }),
]);

export type View = z.infer<typeof ViewSchema>;

export const CollectionSchema = z.object({
  name: z.string(),
  folder: z.string(),
  label: z.string(),
  /** A lucide icon name. */
  icon: z.string(),
  color: PaletteColorSchema,
  titleField: z.string().nullable(),
  /** Up to three field names shown under the title in lists, cards and link chips. */
  summary: z.array(z.string()),
  /** Schema order first, then inferred fields in order of first appearance. */
  fields: z.array(FieldDefSchema),
  /** The first view is the default. Never empty: a collection without declared views gets one table. */
  views: z.array(ViewSchema).min(1),
  doneField: z.string().nullable(),
  /** Optional opt-in (`true`) or opt-out (`false`) for internal issues on this collection's items. */
  issues: z.boolean().optional(),
  /** Vault path of the template, if the folder has one. */
  template: z.string().nullable(),
  templateFields: FieldsSchema.optional(),
  /** Items visible with the current privacy setting. */
  count: z.number(),
  /** How many more items the current privacy setting hides. Only a number: no path, title or field. */
  hiddenCount: z.number().optional(),
  declared: z.boolean(),
});

export type Collection = z.infer<typeof CollectionSchema>;

export const ItemSummarySchema = z.object({
  /** Vault-relative POSIX path, e.g. `reading/books/the-quiet-garden.md`. The item's identity. */
  path: z.string(),
  slug: z.string(),
  title: z.string(),
  collection: z.string().nullable(),
  fields: FieldsSchema,
  private: z.boolean(),
  readonly: z.boolean(),
  /** Content hash of the whole file (sha256 hex), sent back as `baseHash` on writes. */
  hash: z.string(),
  linkCount: z.number(),
  aliases: z.array(z.string()).optional(),
  /** The first words of the page as plain text, privacy-filtered; absent when it has none. */
  excerpt: z.string().optional(),
});

export type ItemSummary = z.infer<typeof ItemSummarySchema>;

export const LinkRefSchema = z.object({
  /** The link as written, e.g. `[[marta-quiroga|Marta]]`. */
  raw: z.string(),
  /** The target part: a slug or a vault path without `.md`. */
  target: z.string(),
  alias: z.string().nullable(),
  heading: z.string().nullable(),
  /** Path of the item it points to; null when unresolved (or hidden by privacy). */
  resolved: z.string().nullable(),
  /** Where the link was found: a frontmatter key, or null for the body. */
  field: z.string().nullable(),
});

export type LinkRef = z.infer<typeof LinkRefSchema>;

export const LinkedItemSchema = z.object({
  item: ItemSummarySchema,
  outgoing: z.boolean(),
  incoming: z.boolean(),
  incomingFields: z.array(z.string()).optional(),
});

export type LinkedItem = z.infer<typeof LinkedItemSchema>;

export const ProblemKindSchema = z.enum([
  "unresolved-link",
  "duplicate-slug",
  "duplicate-alias",
  "frontmatter",
  "missing-required",
  "enum-value",
  "wrong-type",
  "check",
]);

export type ProblemKind = z.infer<typeof ProblemKindSchema>;

export const ProblemSchema = z.object({
  /** Stable across re-indexing while the problem stays the same. */
  id: z.string(),
  kind: ProblemKindSchema,
  /** File the problem belongs to; null for a check output line that names no vault path. */
  path: z.string().nullable(),
  message: z.string(),
  field: z.string().nullable(),
  line: z.number().nullable(),
});

export type Problem = z.infer<typeof ProblemSchema>;

export const OriginSchema = z.enum(["app", "agent", "sync", "external", "other"]);

export type Origin = z.infer<typeof OriginSchema>;

export const CommitSchema = z.object({
  hash: z.string(),
  shortHash: z.string(),
  /** ISO 8601. */
  date: z.string(),
  origin: OriginSchema,
  subject: z.string(),
  files: z.array(z.string()),
  /** App and agent commits can be undone (`git revert`). */
  undoable: z.boolean(),
});

export type Commit = z.infer<typeof CommitSchema>;

export const ItemDetailSchema = ItemSummarySchema.extend({
  /** Markdown body without the frontmatter; private lines removed unless private mode is on. */
  body: z.string(),
  /**
   * The whole file, for "Edit source". Null when the server withheld something from this response
   * (private lines with private mode off), so editing the source cannot drop hidden content.
   */
  source: z.string().nullable(),
  /** Why the frontmatter could not be parsed, if it could not. */
  frontmatterError: z.string().nullable(),
  links: z.array(LinkRefSchema),
  linked: z.array(LinkedItemSchema),
  problems: z.array(ProblemSchema),
  history: z.array(CommitSchema),
});

export type ItemDetail = z.infer<typeof ItemDetailSchema>;

export const GraphNodeSchema = z.object({
  modified: z.number().optional(),
  /** The item path. */
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  collection: z.string().nullable(),
  linkCount: z.number(),
  aliases: z.array(z.string()).optional(),
  tags: z.array(z.string()),
});

export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeSchema = z.object({ source: z.string(), target: z.string() });

export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

export const GraphSchema = z.object({
  nodes: z.array(GraphNodeSchema),
  edges: z.array(GraphEdgeSchema),
});

export type Graph = z.infer<typeof GraphSchema>;

export const SearchResultSchema = z.object({
  path: z.string(),
  slug: z.string(),
  title: z.string(),
  collection: z.string().nullable(),
  /** A short plain-text excerpt around the match, privacy-filtered. */
  snippet: z.string(),
  score: z.number(),
});

export type SearchResult = z.infer<typeof SearchResultSchema>;

export const AgendaEntrySchema = z.object({
  item: ItemSummarySchema,
  field: z.string(),
  /** `YYYY-MM-DD`. Only full dates reach the agenda. */
  day: z.string(),
  overdue: z.boolean(),
  done: z.boolean(),
});

export type AgendaEntry = z.infer<typeof AgendaEntrySchema>;

export const StaleEntrySchema = z.object({
  item: ItemSummarySchema,
  field: z.string(),
  /** The value as written (`2026-02` or `2026-02-14`). */
  date: z.string(),
  ageDays: z.number(),
  tier: z.string().optional(),
  priority: z.number().optional(),
});

export type StaleEntry = z.infer<typeof StaleEntrySchema>;

export const TodaySchema = z.object({
  /** Today in the server's timezone, `YYYY-MM-DD`. */
  today: z.string(),
  /** Dated items from today to today + 13 days, plus overdue unfinished items; sorted by day. */
  agenda: z.array(AgendaEntrySchema),
  /** Oldest first, at most 5. */
  stale: z.array(StaleEntrySchema),
  keepInTouch: z.array(StaleEntrySchema).optional(),
  problemCount: z.number(),
  /** The last 10 commits. */
  recent: z.array(CommitSchema),
  /** Collection that quick-add creates items in: the first, in navigation order, with a `done` field. */
  quickAddCollection: z.string().nullable(),
});

export type Today = z.infer<typeof TodaySchema>;

export const SyncStateSchema = z.enum(["local", "idle", "syncing", "conflict", "error"]);

export type SyncState = z.infer<typeof SyncStateSchema>;

export const SyncStatusSchema = z.object({
  state: SyncStateSchema,
  /** Whether a remote is configured. The remote URL itself is never sent. */
  remote: z.boolean(),
  lastPullAt: z.string().nullable(),
  lastPushAt: z.string().nullable(),
  /** Local commits not pushed yet. */
  ahead: z.number(),
  /** Files in conflict while `state` is `conflict`. */
  conflictFiles: z.array(z.string()),
  message: z.string().nullable(),
});

export type SyncStatus = z.infer<typeof SyncStatusSchema>;

export const MetaSchema = z.object({
  /** Monotonic index version; bumps on every index change. */
  version: z.number(),
  vaultName: z.string(),
  today: z.string(),
  timezone: z.string(),
  /** In navigation order. */
  collections: z.array(CollectionSchema),
  notesCount: z.number(),
  /** Every page the current privacy setting hides, in collections and outside them. */
  hiddenCount: z.number().optional(),
  problemCount: z.number(),
  sync: SyncStatusSchema,
});

export type Meta = z.infer<typeof MetaSchema>;
