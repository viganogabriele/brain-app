import {
  FilterSchema,
  daysBetween,
  lastDay,
  staleDays,
  type Filter,
  firstDay,
  parseVaultDate,
  type Collection,
  type ItemSummary,
  type View,
} from "@brain/shared";
import { z } from "zod";

import { fieldText, isNumber } from "../fields/field-value-view.tsx";
import {
  fieldLabel,
  followUpField,
  isBlank,
  isPlaceholder,
  timelineField,
  valueLabel,
  visibleFields,
} from "./presentation.ts";

export const collectionSearchSchema = z.object({
  view: z.enum(["table", "board", "calendar", "cards"]).optional().catch(undefined),
  field: z.string().optional().catch(undefined),
  sort: z.string().optional().catch(undefined),
  /** Items that need something: a contact that is overdue, details that are missing. */
  scope: z.enum(["overdue", "incomplete"]).optional().catch(undefined),
  saved: z.string().optional().catch(undefined),
  conditions: z.array(FilterSchema).optional().catch(undefined),
  filter: z.string().optional().catch(undefined),
  value: z.string().optional().catch(undefined),
});

export type CollectionSearch = z.infer<typeof collectionSearchSchema>;

export type Scope = NonNullable<CollectionSearch["scope"]>;

/** How items are laid out. "cards" is a timeline for collections with a date to place them on. */
export type Layout = NonNullable<CollectionSearch["view"]>;

/**
 * The layout a collection opens with: the first one its schema declares, unless that is a plain table
 * of things that happened, which reads better in order of time.
 */
export function defaultLayout(collection: Collection): Layout {
  const first = collection.views.find((view) => !view.label)?.type ?? "table";

  return first === "table" && timelineField(collection) ? "cards" : first;
}

export function inScope(
  item: ItemSummary,
  collection: Collection,
  scope: Scope,
  today: string,
): boolean {
  if (scope === "incomplete")
    return visibleFields(collection).some((field) => {
      const value = item.fields[field.name];

      return collection.summary.includes(field.name) && (isBlank(value) || isPlaceholder(value));
    });

  const field = followUpField(collection);

  if (!field) return false;
  const days = staleDays(field.staleAfterDays, item.fields);

  if (days === null) return false;
  const date = parseVaultDate(fieldText(item.fields[field.name]));

  return date ? daysBetween(lastDay(date), today) > days : field.staleAfterDays === days;
}

/** The orders worth offering, in words: "Date, newest first" rather than "Date, descending". */
export function sortOptions(
  collection: Collection,
  current = "title",
): Array<{ value: string; label: string }> {
  const fields = visibleFields(collection).filter((field) => field.name !== collection.titleField);

  const options = [
    { value: "title", label: "A to Z" },
    { value: "-title", label: "Z to A" },
    ...fields.flatMap((field) => {
      const name = fieldLabel(field.name);
      const { name: key, type, values } = field;

      if (type === "date")
        return [
          { value: `-${key}`, label: `${name}: newest first` },
          { value: key, label: `${name}: oldest first` },
        ];

      if (type === "number")
        return [
          { value: `-${key}`, label: `${name}: highest first` },
          { value: key, label: `${name}: lowest first` },
        ];

      const first = values?.[0];
      const last = values?.at(-1);

      return type === "enum" && first && last
        ? [
            { value: key, label: `${name}: ${valueLabel(first)} first` },
            { value: `-${key}`, label: `${name}: ${valueLabel(last)} first` },
          ]
        : [];
    }),
  ];

  if (options.some((option) => option.value === current)) return options;
  const name = fieldLabel(current.replace(/^-/, ""));

  // An order chosen from a column's heading or in a link still has to be named.
  return [
    ...options,
    { value: current, label: `${name}: ${current.startsWith("-") ? "Z to A" : "A to Z"}` },
  ];
}

/** A view that filters is a choice of items: without a name of its own it takes one from its values. */
function named(view: View): View {
  if (view.label || !view.filter?.length) return view;

  const values = view.filter.flatMap((condition) =>
    condition.op === "not" ? [] : condition.values,
  );

  return { ...view, label: values.map(valueLabel).join(", ") || "Filtered" };
}

export function supportedViews(collection: Collection, items: ItemSummary[]): View[] {
  const declared = collection.views.map(named);
  const result = [...declared];

  if (!result.some((view) => view.type === "table" && !view.label))
    result.push({ type: "table", sort: null });

  // Saved views may use fields that would never be inferred as a board or calendar.
  for (const view of declared) {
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

export function conditionsOf(search: CollectionSearch): Filter[] {
  if (search.conditions) return search.conditions;

  return search.filter
    ? [{ field: search.filter, op: "is", values: search.value === undefined ? [] : [search.value] }]
    : [];
}

/** Whether an item meets every condition; upper and lower case are the same. */
export function meets(item: ItemSummary, conditions: Filter[]): boolean {
  return conditions.every((condition) => {
    const value = item.fields[condition.field];

    if (condition.op === "empty") return isBlank(value);

    if (!condition.values.length) return true;

    // No value at all is a choice like the others: `""` picks the items that lack the field.
    const actual = [isBlank(value) ? "" : (value ?? "")]
      .flat()
      .map((entry) => fieldText(entry).toLocaleLowerCase());

    const matches = condition.values.some((choice) => actual.includes(choice.toLocaleLowerCase()));

    return condition.op === "not" ? !matches : matches;
  });
}

/** The items a search keeps, in the order they came. */
export function filterItems(
  items: ItemSummary[],
  conditions: Filter[],
  query: string,
): ItemSummary[] {
  const needle = query.trim().toLocaleLowerCase();

  return items.filter(
    (item) =>
      meets(item, conditions) &&
      (!needle ||
        [item.title, item.excerpt ?? "", ...Object.values(item.fields).map(fieldText)].some(
          (text) => text.toLocaleLowerCase().includes(needle),
        )),
  );
}

/** Sorts by a field name, `-field` for descending, or `title`. Items without the field go last. */
export function sortItems(
  items: ItemSummary[],
  collection: Collection | undefined,
  sort: string,
): ItemSummary[] {
  const descending = sort.startsWith("-");
  const name = descending ? sort.slice(1) : sort;
  const field = collection?.fields.find((entry) => entry.name === name);

  return items.toSorted((left, right) => {
    const a = name === "title" ? left.title : left.fields[name];
    const b = name === "title" ? right.title : right.fields[name];

    if (isBlank(a) || isBlank(b)) return Number(isBlank(a)) - Number(isBlank(b));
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

export function visibleItems(
  items: ItemSummary[],
  collection: Collection,
  search: CollectionSearch,
  query: string,
  sort: string,
): ItemSummary[] {
  return sortItems(filterItems(items, conditionsOf(search), query), collection, sort);
}
