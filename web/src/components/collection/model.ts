import {
  FilterSchema,
  type Filter,
  firstDay,
  parseVaultDate,
  type Collection,
  type FieldValue,
  type ItemSummary,
  type View,
} from "@brain/shared";
import { z } from "zod";

import { fieldText, isNumber } from "../fields/field-value-view.tsx";

export const collectionSearchSchema = z.object({
  view: z.enum(["table", "board", "calendar", "cards"]).optional().catch(undefined),
  field: z.string().optional().catch(undefined),
  sort: z.string().optional().catch(undefined),
  saved: z.string().optional().catch(undefined),
  conditions: z.array(FilterSchema).optional().catch(undefined),
  filter: z.string().optional().catch(undefined),
  value: z.string().optional().catch(undefined),
});

export type CollectionSearch = z.infer<typeof collectionSearchSchema>;

export function supportedViews(collection: Collection, items: ItemSummary[]): View[] {
  const result = [...collection.views];

  if (!result.some((view) => view.type === "table" && !view.label))
    result.push({ type: "table", sort: null });

  // Saved views may use fields that would never be inferred as a board or calendar.
  for (const view of collection.views) {
    if (!view.label) continue;

    if (
      view.type === "board" &&
      !result.some(
        (entry) => entry.type === "board" && !entry.label && entry.groupBy === view.groupBy,
      )
    )
      result.push({ type: "board", groupBy: view.groupBy });

    if (
      view.type === "calendar" &&
      !result.some(
        (entry) => entry.type === "calendar" && !entry.label && entry.field === view.field,
      )
    )
      result.push({ type: "calendar", field: view.field });
  }

  for (const field of collection.fields.toSorted(
    (a, b) => Number(b.type === "enum") - Number(a.type === "enum"),
  )) {
    const values = new Set(
      items.flatMap((item) => {
        const text = fieldText(item.fields[field.name]);

        return text ? [text] : [];
      }),
    );

    if (
      (field.type === "enum" ||
        (field.type === "text" &&
          field.name !== collection.titleField &&
          values.size > 0 &&
          values.size <= 8 &&
          [...values].every((value) => value.length < 40))) &&
      !result.some((view) => view.type === "board" && !view.label && view.groupBy === field.name)
    )
      result.push({ type: "board", groupBy: field.name });

    if (
      field.type === "date" &&
      field.agenda &&
      !result.some((view) => view.type === "calendar" && !view.label && view.field === field.name)
    )
      result.push({ type: "calendar", field: field.name });
  }

  return result;
}

function empty(value: FieldValue | undefined) {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

export function conditionsOf(search: CollectionSearch): Filter[] {
  if (search.conditions) return search.conditions;

  return search.filter
    ? [{ field: search.filter, op: "is", values: search.value === undefined ? [] : [search.value] }]
    : [];
}

export function visibleItems(
  items: ItemSummary[],
  collection: Collection,
  search: CollectionSearch,
  query: string,
  sort: string,
): ItemSummary[] {
  const conditions = conditionsOf(search);
  const needle = query.toLocaleLowerCase();

  const filtered = items.filter((item) => {
    if (
      ![item.title, ...Object.values(item.fields).map(fieldText)].some((text) =>
        text.toLocaleLowerCase().includes(needle),
      )
    )
      return false;

    return conditions.every((condition) => {
      const value = item.fields[condition.field];

      if (condition.op === "empty") return empty(value);

      if (!condition.values.length) return true;

      const actual = (Array.isArray(value) ? value : [value]).map((entry) =>
        fieldText(entry).toLocaleLowerCase(),
      );

      const matches = condition.values.some((choice) =>
        actual.includes(choice.toLocaleLowerCase()),
      );

      return condition.op === "not" ? !matches : matches;
    });
  });

  const descending = sort.startsWith("-");
  const name = descending ? sort.slice(1) : sort;
  const field = collection.fields.find((entry) => entry.name === name);

  return filtered.toSorted((left, right) => {
    const a = name === "title" ? left.title : left.fields[name];
    const b = name === "title" ? right.title : right.fields[name];

    if (empty(a) || empty(b)) return Number(empty(a)) - Number(empty(b));
    let difference: number;

    if (field?.type === "enum" && field.values) {
      const ai = field.values.indexOf(fieldText(a));
      const bi = field.values.indexOf(fieldText(b));

      if (ai < 0 || bi < 0) return Number(ai < 0) - Number(bi < 0);
      difference = ai - bi;
    } else if (field?.type === "number" && isNumber(a) && isNumber(b)) difference = a - b;
    else if (field?.type === "date") {
      const ad = parseVaultDate(fieldText(a));
      const bd = parseVaultDate(fieldText(b));
      difference = (ad ? firstDay(ad) : fieldText(a)).localeCompare(
        bd ? firstDay(bd) : fieldText(b),
      );
    } else difference = fieldText(a).localeCompare(fieldText(b), undefined, { numeric: true });

    return descending ? -difference : difference;
  });
}
