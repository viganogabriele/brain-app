import {
  YamlRecordSchema,
  type Filter,
  type Meta,
  type WidgetBlock,
  type WidgetSize,
  type YamlRecord,
  type YamlValue,
} from "@brain/shared";
import type { LucideIcon } from "lucide-react";
import { useRef, type ComponentType } from "react";
import { z } from "zod";

import type { CollectionSearch } from "../../collection/model.ts";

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
  | (FieldBase & { kind: "item" | "date" | "links" })
  /** `none` says what choosing nothing means, when it is not "all of them". */
  | (FieldBase & { kind: "collections"; none?: string });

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
  /** The page that shows everything this widget summarises: an "Open" link in its title row. */
  link?: (options: YamlRecord, meta: Meta) => WidgetLink | null;
  /** A small live figure next to the title (a count), read from the widget's own data. */
  aside?: ComponentType<{ options: YamlRecord; meta: Meta }>;
}

/** Pages a widget's title row can open. */
export type WidgetLink =
  | {
      to:
        | "/delegations"
        | "/documents"
        | "/study"
        | "/tasks"
        | "/today"
        | "/graph"
        | "/issues"
        | "/problems";
    }
  | { to: "/c/$name"; name: string; search?: CollectionSearch }
  | { to: "/items/$"; slug: string };

/**
 * The same value for as long as its content does not change: options are re-read from the file on every
 * render, so lists and records derived from them are new objects each time and would defeat `useMemo`.
 */
export function useStable<T>(value: T): T {
  const ref = useRef(value);
  const key = JSON.stringify(value);
  const last = useRef(key);

  if (last.current !== key) {
    last.current = key;
    ref.current = value;
  }

  return ref.current;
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

/** A widget's `where:` as the conditions of a collection page: both show the same items. */
export function conditionsFor(where: YamlRecord): Filter[] {
  return Object.entries(where).map(([field, value]): Filter => {
    if (value === null || value === "") return { field, op: "empty", values: [] };
    const values = Array.isArray(value) ? value.map(textOf) : [textOf(value)];

    return { field, op: values.length > 1 ? "any" : "is", values };
  });
}

/** The search that opens a widget's own list on the collection page. */
export function searchFor(options: YamlRecord): CollectionSearch {
  const conditions = conditionsFor(record(options.where));

  return {
    conditions: conditions.length ? conditions : undefined,
    sort: str(options.sort) || undefined,
  };
}
