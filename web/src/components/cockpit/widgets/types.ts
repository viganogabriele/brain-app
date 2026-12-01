import {
  YamlRecordSchema,
  type Meta,
  type WidgetBlock,
  type WidgetSize,
  type YamlRecord,
  type YamlValue,
} from "@brain/shared";
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { z } from "zod";

interface FieldBase {
  key: string;
  label: string;
  help?: string;
}

/** One editable option of a widget, rendered as a form field in its settings. */
export type OptionField =
  | (FieldBase & { kind: "text" | "textarea" | "lines"; placeholder?: string })
  | (FieldBase & { kind: "number"; min?: number; max?: number })
  | (FieldBase & { kind: "boolean"; fallback?: boolean })
  | (FieldBase & { kind: "select"; options: Array<{ value: string; label: string }> })
  | (FieldBase & { kind: "collection"; optional?: boolean })
  | (FieldBase & {
      kind: "field";
      /** The option holding the collection whose fields are offered. */
      collectionKey: string;
      types?: string[];
      optional?: boolean;
    })
  | (FieldBase & { kind: "where"; collectionKey: string })
  | (FieldBase & { kind: "collections" | "item" | "date" | "links" });

export interface WidgetProps {
  block: WidgetBlock;
  options: YamlRecord;
  meta: Meta;
  size: WidgetSize;
  height: number;
  editing: boolean;
  /** Rewrites this widget's options in the dashboard file (for widgets that keep state there). */
  update: (options: YamlRecord) => void;
}

export interface WidgetDefinition {
  type: string;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Gallery grouping. */
  group: "Overview" | "Vault" | "Time" | "Capture" | "Mind";
  defaults: YamlRecord;
  size: WidgetSize;
  height: number;
  fields: OptionField[];
  /** Whether the frame draws the widget's title row; the hero draws its own. */
  chrome?: "card" | "bare";
  component: ComponentType<WidgetProps>;
  /** Whether the widget can be used with the given vault (e.g. needs a collection). */
  available?: (meta: Meta) => boolean;
  /** A default title, from options when they say more than the label. */
  title?: (options: YamlRecord, meta: Meta) => string;
}

/* Widget options come from hand-written YAML: each read goes through a schema with a fallback. */

const Text = z.union([z.string(), z.number()]).transform(String);
const Numeric = z.coerce.number().refine(Number.isFinite);
const Texts = z.union([z.array(Text), Text.transform((value) => [value])]);

export function str(value: YamlValue | undefined, fallback = ""): string {
  const parsed = Text.safeParse(value);

  return parsed.success ? parsed.data : fallback;
}

export function num(value: YamlValue | undefined, fallback: number): number {
  const parsed = Numeric.safeParse(value);

  return value !== null && value !== undefined && value !== "" && parsed.success
    ? parsed.data
    : fallback;
}

export function bool(value: YamlValue | undefined, fallback: boolean): boolean {
  const parsed = z.boolean().safeParse(value);

  return parsed.success ? parsed.data : fallback;
}

export function strings(value: YamlValue | undefined): string[] {
  const parsed = Texts.safeParse(value);

  return parsed.success ? parsed.data.filter((entry) => entry.trim() !== "") : [];
}

export function record(value: YamlValue | undefined): YamlRecord {
  const parsed = YamlRecordSchema.safeParse(value);

  return parsed.success ? parsed.data : {};
}

/** A frontmatter or option value as display text. */
export function textOf(value: YamlValue | undefined): string {
  if (value === null || value === undefined) return "";

  if (Array.isArray(value)) return value.map((entry) => textOf(entry)).join(", ");

  const text = Text.safeParse(value);

  if (text.success) return text.data;

  return z.boolean().safeParse(value).success ? String(value === true) : JSON.stringify(value);
}
