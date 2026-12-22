import type { Collection, FieldDef, Filter, GraphNode, ItemSummary } from "@brain/shared";

import { fieldText, readableText } from "../fields/field-value-view.tsx";
import { valueLabel, visibleFields } from "./presentation.ts";

/** A field worth filtering by: its values repeat, so each one gathers a group of items. */
export interface Facet {
  field: FieldDef;
  options: Array<{ value: string; label: string; count: number }>;
}

/** More choices than this is a search, not a filter. */
const MOST_CHOICES = 40;

function valuesOf(item: ItemSummary, name: string): string[] {
  const texts = [item.fields[name]].flat().map(fieldText).filter(Boolean);

  // An item without the field is a choice of its own: "None".
  return texts.length ? [...new Set(texts)] : [""];
}

function labelOf(field: FieldDef, value: string, targets: GraphNode[]): string {
  if (value === "") return "None";

  if (field.type === "boolean") return value === "true" ? "Yes" : "No";

  return field.type === "enum" ? valueLabel(value) : readableText(value, targets);
}

const rank = (field: FieldDef) => (field.type === "enum" ? 0 : field.type === "boolean" ? 1 : 2);

/** The choices of a field with how many items have each; declared values keep the schema's order. */
export function facetOptions(
  field: FieldDef,
  items: ItemSummary[],
  targets: GraphNode[] = [],
): Facet["options"] {
  const counts = new Map<string, number>((field.values ?? []).map((value) => [value, 0]));
  // "Rome" and "rome" are one choice, as they are one filter: the first spelling names it.
  const spellings = new Map([...counts.keys()].map((value) => [value.toLocaleLowerCase(), value]));

  for (const item of items) {
    const names = valuesOf(item, field.name).map((value) => {
      const spelling = spellings.get(value.toLocaleLowerCase()) ?? value;
      spellings.set(value.toLocaleLowerCase(), spelling);

      return spelling;
    });

    for (const value of new Set(names)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  const declared = new Set(field.values);

  return [...counts]
    .toSorted(([a, countA], [b, countB]) => {
      if (a === "" || b === "") return Number(a === "") - Number(b === "");

      // Entries start in the declared order, which the sort keeps.
      if (declared.has(a) || declared.has(b))
        return Number(declared.has(b)) - Number(declared.has(a));

      return countB - countA || a.localeCompare(b);
    })
    .map(([value, count]) => ({ value, label: labelOf(field, value, targets), count }));
}

/**
 * The filters a collection offers, most telling first: states, then yes/no fields, then any field whose
 * values come back often enough to group by. Free text, dates and numbers are for search and sorting.
 */
export function facetsOf(
  collection: Collection,
  items: ItemSummary[],
  targets: GraphNode[] = [],
): Facet[] {
  return visibleFields(collection)
    .filter(
      (field) =>
        field.name !== collection.titleField &&
        !field.alias &&
        field.type !== "date" &&
        field.type !== "number",
    )
    .flatMap((field) => {
      const options = facetOptions(field, items, targets);
      const used = options.filter((option) => option.count > 0);

      if (used.length < 2) return [];

      if (rank(field) < 2) return [{ field, options }];
      const real = used.filter((option) => option.value !== "");
      const uses = real.reduce((sum, option) => sum + option.count, 0);

      return real.length <= MOST_CHOICES && uses >= real.length * 1.5 ? [{ field, options }] : [];
    })
    .toSorted((a, b) => rank(a.field) - rank(b.field));
}

/** The choices that condition values name, in the spelling of the options. */
function named(values: string[], options: Facet["options"]): string[] {
  return values.map(
    (value) =>
      options.find((option) => option.value.toLocaleLowerCase() === value.toLocaleLowerCase())
        ?.value ?? value,
  );
}

/**
 * Which choices the conditions on one field tick. An exclusion or several conditions together (from a
 * link) are not a set of ticks: none is shown, and `describe` says what is in force instead.
 */
export function chosenValues(conditions: Filter[], options: Facet["options"]): string[] {
  const [condition, ...others] = conditions;

  if (!condition || others.length > 0 || condition.op === "not") return [];

  return condition.op === "empty" ? [""] : named(condition.values, options);
}

/** What the conditions on one field ask for, in words: "Active, Paused" or "not Done". */
export function describe(conditions: Filter[], options: Facet["options"]): string {
  return conditions
    .flatMap((condition) => {
      const values = condition.op === "empty" ? [""] : named(condition.values, options);

      const labels = values.map(
        (value) => options.find((option) => option.value === value)?.label ?? (value || "None"),
      );

      const text =
        labels.length > 2
          ? `${labels.slice(0, 2).join(", ")} +${labels.length - 2}`
          : labels.join(", ");

      if (!text) return [];

      return [condition.op === "not" ? `not ${text}` : text];
    })
    .join(" and ");
}

/** The conditions with one field's choices replaced; no choice left removes the condition. */
export function withChoice(conditions: Filter[], field: string, values: string[]): Filter[] {
  const others = conditions.filter((condition) => condition.field !== field);

  return values.length
    ? [...others, { field, op: values.length === 1 ? "is" : "any", values }]
    : others;
}
