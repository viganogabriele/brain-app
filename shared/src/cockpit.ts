import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { z } from "zod";

/**
 * The cockpit: how the app looks and what its home dashboards show, written as Markdown files inside the
 * vault so they travel with it, diff in git and can be edited by hand, by the app or by an agent.
 *
 *   .brain/theme.md              look and feel (frontmatter) + free notes (body)
 *   .brain/dashboards/<name>.md  one dashboard per file: frontmatter + a body of ```widget blocks
 *                                interleaved with plain Markdown (headings become section titles)
 *
 * Read
 *   GET  /api/cockpit              → CockpitFiles (missing files come back generated, `exists: false`)
 *   GET  /api/activity?days=       → ActivityDay[] (commits per day, privacy-filtered)
 * Write
 *   POST /api/cockpit/write        CockpitWriteRequest → CockpitWriteResult
 *   POST /api/cockpit/remove       CockpitRemoveRequest → CockpitWriteResult
 */

export const THEME_PATH = ".brain/theme.md";
export const DASHBOARD_DIR = ".brain/dashboards";
export const DASHBOARD_NAME = /^[a-z0-9][a-z0-9-]{0,47}$/;

export function dashboardPath(name: string): string {
  return `${DASHBOARD_DIR}/${name}.md`;
}

/** True for the only paths the cockpit routes may write. */
export function isCockpitPath(path: string): boolean {
  if (path === THEME_PATH) return true;
  const match = /^\.brain\/dashboards\/([^/]+)\.md$/.exec(path);

  return match !== null && DASHBOARD_NAME.test(match[1] ?? "");
}

export const CockpitFileSchema = z.object({
  path: z.string(),
  source: z.string(),
  /** sha256 of the file on disk; null when the file does not exist yet. */
  hash: z.string().nullable(),
  exists: z.boolean(),
});

export type CockpitFile = z.infer<typeof CockpitFileSchema>;

export const CockpitFilesSchema = z.object({
  theme: CockpitFileSchema,
  dashboards: z.array(CockpitFileSchema),
});

export type CockpitFiles = z.infer<typeof CockpitFilesSchema>;

export const CockpitWriteRequestSchema = z.object({
  path: z.string().min(1),
  content: z.string().max(200_000),
  /** The hash the client read; null when it believes the file does not exist yet. */
  baseHash: z.string().nullable(),
});

export type CockpitWriteRequest = z.infer<typeof CockpitWriteRequestSchema>;

export const CockpitRemoveRequestSchema = z.object({
  path: z.string().min(1),
  baseHash: z.string().min(1),
});

export type CockpitRemoveRequest = z.infer<typeof CockpitRemoveRequestSchema>;

export const CockpitWriteResultSchema = z.object({
  commit: z.string().nullable(),
  path: z.string(),
  hash: z.string().nullable(),
});

export type CockpitWriteResult = z.infer<typeof CockpitWriteResultSchema>;

export const ActivityDaySchema = z.object({ date: z.string(), count: z.number() });

export type ActivityDay = z.infer<typeof ActivityDaySchema>;

export const ActivityQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(730).default(182),
  private: z.enum(["0", "1"]).optional(),
});

/* ------------------------------------------------------------------------------------------------ */
/* YAML values                                                                                      */
/* ------------------------------------------------------------------------------------------------ */

/** A value as YAML gives it back: what a frontmatter key or a widget option can hold. */
export type YamlValue = string | number | boolean | null | YamlValue[] | YamlRecord;

export interface YamlRecord {
  [key: string]: YamlValue;
}

export const YamlValueSchema: z.ZodType<YamlValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(YamlValueSchema),
    z.record(z.string(), YamlValueSchema),
  ]),
);

export const YamlRecordSchema: z.ZodType<YamlRecord> = z.record(z.string(), YamlValueSchema);

/** Reads YAML text into a mapping; anything else (a list, a scalar, unsupported tags) is refused. */
function parseMapping(text: string): YamlRecord {
  // Dates stay strings (`2026-05-01`), as everywhere else in the vault.
  const parsed = YamlRecordSchema.safeParse(parseYaml(text, { schema: "core" }) ?? {});

  if (!parsed.success) throw new Error("Expected `key: value` lines");

  return parsed.data;
}

/* ------------------------------------------------------------------------------------------------ */
/* Frontmatter                                                                                      */
/* ------------------------------------------------------------------------------------------------ */

export interface SplitDocument {
  data: YamlRecord;
  body: string;
  /** Set when the frontmatter could not be read; `data` is then empty. */
  error: string | null;
}

function messageOf(error: Error | string): string {
  return error instanceof Error ? error.message : error;
}

export function splitFrontmatter(source: string): SplitDocument {
  const text = source.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);

  if (!match) return { data: {}, body: text, error: null };
  const body = text.slice(match[0].length);

  try {
    return { data: parseMapping(match[1] ?? ""), body, error: null };
  } catch (error) {
    return { data: {}, body, error: messageOf(error instanceof Error ? error : String(error)) };
  }
}

/** Frontmatter to write: unset keys (`undefined`, empty strings) are left out. */
export type FrontmatterInput = Record<string, YamlValue | undefined>;

function yamlOf(data: FrontmatterInput): string {
  const clean = Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined && value !== ""),
  );

  return Object.keys(clean).length === 0
    ? ""
    : stringifyYaml(clean, { lineWidth: 0, defaultStringType: "PLAIN" }).trimEnd();
}

export function joinFrontmatter(data: FrontmatterInput, body: string): string {
  const yaml = yamlOf(data);
  const rest = body.replace(/^\n+/, "").trimEnd();

  return `${yaml ? `---\n${yaml}\n---\n` : ""}${rest ? `\n${rest}\n` : ""}`;
}

/* ------------------------------------------------------------------------------------------------ */
/* Theme                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

export const ACCENTS = {
  aurora: "#7c9cff",
  violet: "#a78bfa",
  cyan: "#5ee7f2",
  lime: "#c5f35c",
  mint: "#5eead4",
  amber: "#fbbf6a",
  coral: "#ff8a7a",
  rose: "#fb7eb3",
  ice: "#e6edf7",
} as const;

export const AccentNameSchema = z.enum([
  "aurora",
  "violet",
  "cyan",
  "lime",
  "mint",
  "amber",
  "coral",
  "rose",
  "ice",
]);

export type AccentName = z.infer<typeof AccentNameSchema>;

export const BACKGROUNDS = ["aurora", "nebula", "grid", "stars", "mesh", "plain"] as const;
export const FONTS = ["geist", "urbanist", "inter", "editorial", "mono"] as const;
export const DENSITIES = ["compact", "comfortable", "spacious"] as const;
export const MOTIONS = ["full", "subtle", "none"] as const;
export const SURFACES = ["glass", "solid", "outline"] as const;

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** An accent as written in theme.md: a name from ACCENTS or a hex colour. */
const AccentSchema = z.union([AccentNameSchema, z.string().regex(HEX)]);

/** The hex colour of an accent value. */
export function accentHex(value: string): string {
  const named = AccentNameSchema.safeParse(value);
  const hex = named.success ? ACCENTS[named.data] : value;

  if (/^#[0-9a-f]{3}$/i.test(hex)) {
    return `#${hex
      .slice(1)
      .split("")
      .map((char) => char + char)
      .join("")}`;
  }

  return hex;
}

/** A number kept within bounds: an out-of-range value is clamped, an unreadable one falls back. */
function clamped(min: number, max: number, fallback: number) {
  return z.coerce
    .number()
    .refine(Number.isFinite)
    .transform((value) => Math.min(max, Math.max(min, value)))
    .catch(fallback);
}

export const ThemeSchema = z.object({
  /** What the app is called, and how it greets you. */
  name: z.string().max(60).catch(""),
  accent: AccentSchema.catch("aurora"),
  /** A second colour for gradients; defaults to a hue shift of the accent. */
  accent2: AccentSchema.optional().catch(undefined),
  background: z.enum(BACKGROUNDS).catch("aurora"),
  /** 0 – 100: how strong the ambient light is. */
  glow: clamped(0, 100, 60),
  surface: z.enum(SURFACES).catch("glass"),
  font: z.enum(FONTS).catch("geist"),
  density: z.enum(DENSITIES).catch("comfortable"),
  /** Corner radius of panels in pixels. */
  radius: clamped(0, 36, 22),
  motion: z.enum(MOTIONS).catch("full"),
  /** Grain texture on top of the background. */
  grain: z.boolean().catch(true),
  /** Mouse-following spotlight on cards. */
  spotlight: z.boolean().catch(true),
  /** Sidebar sections in order. Unknown names are ignored. */
  sidebar: z.array(z.string()).optional().catch(undefined),
});

export type Theme = z.infer<typeof ThemeSchema>;

export const DEFAULT_THEME: Theme = ThemeSchema.parse({});

/** The name on screen everywhere: the theme's `name`, or a neutral one while none is set. */
export function appNameOf(theme: Pick<Theme, "name">): string {
  return theme.name.trim() || "Brain";
}

export interface ParsedTheme {
  theme: Theme;
  body: string;
  error: string | null;
}

export function parseTheme(source: string): ParsedTheme {
  const { data, body, error } = splitFrontmatter(source);

  return { theme: ThemeSchema.parse(data), body, error };
}

const THEME_KEYS = new Set<string>(ThemeSchema.keyof().options);

export function serializeTheme(theme: Theme, body: string, extra: YamlRecord = {}): string {
  return joinFrontmatter({ ...theme, ...extra }, body);
}

/** Frontmatter keys the theme does not know, kept as they are when the app rewrites the file. */
export function themeExtras(source: string): YamlRecord {
  const { data } = splitFrontmatter(source);

  return Object.fromEntries(Object.entries(data).filter(([key]) => !THEME_KEYS.has(key)));
}

export const DEFAULT_THEME_BODY = `# Theme

This file sets the name of the app and how it looks. Edit the frontmatter by hand or from **Settings → Appearance** in the app:
every change made there is written back here as a commit.

- **name**: what the app is called, and how it greets you
- **accent**: ${Object.keys(ACCENTS).join(", ")}, or any hex colour such as \`#ff7a59\`
- **accent2**: optional second colour for gradients
- **background**: ${BACKGROUNDS.join(", ")}
- **glow**: 0 – 100, strength of the ambient light
- **surface**: ${SURFACES.join(", ")}
- **font**: ${FONTS.join(", ")}
- **density**: ${DENSITIES.join(", ")}
- **radius**: corner radius in pixels (0 – 36)
- **motion**: ${MOTIONS.join(", ")}
- **grain**, **spotlight**: true or false
- **sidebar**: order of the sidebar sections (dashboards, workspace, collections)
`;

/** The theme.md the app generates before one exists; `name` is a guess (the git author's first name). */
export function defaultThemeSource(name = ""): string {
  return serializeTheme({ ...DEFAULT_THEME, name }, DEFAULT_THEME_BODY);
}

/* ------------------------------------------------------------------------------------------------ */
/* Dashboards                                                                                       */
/* ------------------------------------------------------------------------------------------------ */

export const WIDGET_SIZES = ["s", "m", "l", "xl", "full"] as const;

export const WidgetSizeSchema = z.enum(WIDGET_SIZES);

export type WidgetSize = z.infer<typeof WidgetSizeSchema>;

/** Columns of a 12-column grid each size spans. */
export const SIZE_SPAN = { s: 3, m: 4, l: 6, xl: 8, full: 12 } satisfies Record<WidgetSize, number>;

export interface WidgetBlock {
  kind: "widget";
  id: string;
  type: string;
  title: string | null;
  size: WidgetSize;
  /** Rows of the grid it spans: 1 – 4. */
  height: number;
  /** Every other key of the block, as written. */
  options: YamlRecord;
  /** Set when the block's YAML could not be read. */
  error: string | null;
  /** The block's original text; kept for blocks with errors so a rewrite never loses them. */
  raw: string;
}

export interface MarkdownBlock {
  kind: "markdown";
  id: string;
  text: string;
}

export type DashboardBlock = WidgetBlock | MarkdownBlock;

export const DashboardMetaSchema = z.object({
  title: z.string().catch(""),
  icon: z.string().catch("layout-dashboard"),
  description: z.string().catch(""),
  /** Lower comes first in the sidebar; the first dashboard is the home page. */
  order: z.coerce.number().catch(100),
  /** The collections that belong to this space; left out, they follow from its widgets. */
  collections: z
    .union([
      // A folder can be called `2026`, which YAML reads as a number.
      z.array(z.union([z.string(), z.number().transform(String)])),
      z.string().transform((name) => [name]),
    ])
    .optional()
    .catch(undefined),
});

export type DashboardMeta = z.infer<typeof DashboardMetaSchema>;

const DASHBOARD_KEYS = new Set<string>(DashboardMetaSchema.keyof().options);

export interface Dashboard {
  name: string;
  path: string;
  meta: DashboardMeta;
  /** Frontmatter keys the dashboard does not know, kept on rewrite. */
  extras: YamlRecord;
  blocks: DashboardBlock[];
  error: string | null;
}

const FENCE = /^(`{3,}|~{3,})\s*(widget|brain)\s*$/;
const RESERVED = new Set(["type", "title", "size", "height"]);

/** The layout keys of a widget block; the rest are its options. */
const WidgetHeadSchema = z.object({
  type: z.string().trim().min(1),
  title: z.string().trim().optional().catch(undefined),
  size: WidgetSizeSchema.catch("m"),
  height: z.coerce.number().int().min(1).max(4).catch(1),
});

function invalidWidget(id: string, raw: string, error: string): WidgetBlock {
  return {
    kind: "widget",
    id,
    type: "invalid",
    title: null,
    size: "m",
    height: 1,
    options: {},
    error,
    raw,
  };
}

export function parseWidget(yaml: string, id: string, raw: string): WidgetBlock {
  let data: YamlRecord;

  try {
    data = parseMapping(yaml);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid YAML";

    return invalidWidget(id, raw, message.split("\n")[0] ?? "Invalid YAML");
  }

  const head = WidgetHeadSchema.safeParse(data);

  if (!head.success) return invalidWidget(id, raw, "A widget needs a `type:` line");

  return {
    kind: "widget",
    id,
    type: head.data.type,
    title: head.data.title || null,
    size: head.data.size,
    height: head.data.height,
    options: Object.fromEntries(Object.entries(data).filter(([key]) => !RESERVED.has(key))),
    error: null,
    raw,
  };
}

export function parseDashboardBody(body: string): DashboardBlock[] {
  const lines = body.split("\n");
  const blocks: DashboardBlock[] = [];
  let text: string[] = [];
  let index = 0;

  const flush = () => {
    const chunk = text.join("\n").trim();

    if (chunk) blocks.push({ kind: "markdown", id: `b${blocks.length}`, text: chunk });

    text = [];
  };

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const open = FENCE.exec(line);

    if (!open) {
      text.push(line);
      index += 1;
      continue;
    }

    const marker = open[1] ?? "```";
    const inner: string[] = [];
    let close = index + 1;

    while (close < lines.length && !(lines[close] ?? "").trimEnd().startsWith(marker)) {
      inner.push(lines[close] ?? "");
      close += 1;
    }

    flush();
    const raw = lines.slice(index, Math.min(close + 1, lines.length)).join("\n");

    blocks.push(parseWidget(inner.join("\n"), `b${blocks.length}`, raw));
    index = close + 1;
  }

  flush();

  return blocks;
}

export function nameOfDashboardPath(path: string): string {
  return path.replace(/^\.brain\/dashboards\//, "").replace(/\.md$/, "");
}

function titleCase(name: string): string {
  return name
    .split("-")
    .filter(Boolean)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}

export function parseDashboard(path: string, source: string): Dashboard {
  const { data, body, error } = splitFrontmatter(source);
  const name = nameOfDashboardPath(path);
  const meta = DashboardMetaSchema.parse(data);

  return {
    name,
    path,
    meta: { ...meta, title: meta.title || titleCase(name) },
    // A `collections:` that cannot be read is kept as written, so saving never loses it.
    extras: Object.fromEntries(
      Object.entries(data).filter(
        ([key]) => !DASHBOARD_KEYS.has(key) || (key === "collections" && !meta.collections),
      ),
    ),
    blocks: parseDashboardBody(body),
    error,
  };
}

function isEmptyOption(value: YamlValue): boolean {
  return value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

export function serializeWidget(block: WidgetBlock): string {
  if (block.error) return block.raw;

  const head = {
    type: block.type,
    title: block.title ?? undefined,
    size: block.size,
    height: block.height === 1 ? undefined : block.height,
  };

  const options = Object.fromEntries(
    Object.entries(block.options).filter(([, value]) => !isEmptyOption(value)),
  );

  const yaml = stringifyYaml(
    Object.fromEntries(
      Object.entries({ ...head, ...options }).filter(([, value]) => value !== undefined),
    ),
    { lineWidth: 0 },
  ).trimEnd();

  return `\`\`\`widget\n${yaml}\n\`\`\``;
}

export function serializeDashboard(dashboard: Pick<Dashboard, "meta" | "extras" | "blocks">) {
  const { collections: unread, ...extras } = dashboard.extras;

  const body = dashboard.blocks
    .map((block) => (block.kind === "markdown" ? block.text : serializeWidget(block)))
    .join("\n\n");

  return joinFrontmatter(
    {
      title: dashboard.meta.title,
      icon: dashboard.meta.icon,
      description: dashboard.meta.description || undefined,
      order: dashboard.meta.order,
      collections: dashboard.meta.collections ?? unread,
      ...extras,
    },
    body,
  );
}

export interface WidgetLayout {
  size?: WidgetSize;
  height?: number;
  title?: string | null;
}

export function newWidget(
  type: string,
  options: YamlRecord = {},
  layout: WidgetLayout = {},
): WidgetBlock {
  return {
    kind: "widget",
    id: `n${Math.random().toString(36).slice(2, 9)}`,
    type,
    title: layout.title ?? null,
    size: layout.size ?? "m",
    height: layout.height ?? 1,
    options,
    error: null,
    raw: "",
  };
}

/** Ordered by `order`, then name. */
export function sortDashboards<T extends Dashboard>(dashboards: T[]): T[] {
  return dashboards.toSorted((a, b) => a.meta.order - b.meta.order || a.name.localeCompare(b.name));
}
