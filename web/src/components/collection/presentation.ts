import type { Collection, FieldDef, FieldValue, ItemSummary } from "@brain/shared";

function isText(value: FieldValue | undefined): value is string {
  return typeof value === "string";
}

export function isPlaceholder(value: FieldValue | undefined): boolean {
  return (
    isText(value) &&
    /^\[[^[\]]*(?:verify|todo|tbd|placeholder|unknown)[^[\]]*\]$/i.test(value.trim())
  );
}

/** `due_date` → "Due date": sentence case, like every other label in the app. */
export function fieldLabel(name: string): string {
  const words = name.replaceAll("_", " ").replaceAll("-", " ").trim();

  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** `never-met` → "Never met": a coded value reads as words; anything written as text stays as it is. */
export function valueLabel(value: string): string {
  return /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/.test(value) ? fieldLabel(value) : value;
}

/** One colour per declared value of an enum, the same on badges, cards and board lanes. */
export function valueTone(field: FieldDef | undefined, value: string): number | undefined {
  const index = field?.values?.indexOf(value) ?? -1;

  return index < 0 ? undefined : index % 6;
}

export function isBlank(value: FieldValue | undefined): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** The share of items with a value in a field, 0 – 1. */
function filled(items: ItemSummary[], name: string): number {
  if (items.length === 0) return 0;

  return items.filter((item) => !isBlank(item.fields[name])).length / items.length;
}

/** The date field that places items on the agenda, if the collection has one. */
export function agendaField(collection: Collection): FieldDef | undefined {
  const calendar = collection.views.find((view) => view.type === "calendar");

  return (
    collection.fields.find(
      (field) => calendar?.type === "calendar" && field.name === calendar.field,
    ) ?? collection.fields.find((field) => field.type === "date" && field.agenda)
  );
}

/** The date that orders a timeline: a collection of events, or of things that were published. */
export function timelineField(collection: Collection): FieldDef | undefined {
  return isEventCollection(collection) || isPublication(collection)
    ? (agendaField(collection) ?? collection.fields.find((field) => field.type === "date"))
    : undefined;
}

/** People, companies, anything known by a name: only for these do initials mean something. */
export function goesByName(collection: Collection): boolean {
  return collection.titleField === "name";
}

/** Collections with a calendar view and no done field read best as a timeline. */
export function isEventCollection(collection: Collection): boolean {
  return !collection.doneField && collection.views.some((view) => view.type === "calendar");
}

/** A date field with `stale_after_days` marks items that need attention when it gets old. */
export function followUpField(collection: Collection): FieldDef | undefined {
  return collection.fields.find((field) => field.type === "date" && field.staleAfterDays !== null);
}

export function visibleFields(collection: Collection): FieldDef[] {
  return collection.fields.filter(
    (field) => !["private", "language", "lang", "slug", "brain_documents"].includes(field.name),
  );
}

/** The fields that say most about an item, best first: the schema's summary, then states and dates. */
export function overviewFields(collection: Collection, omitField?: string, limit = 3): FieldDef[] {
  const candidates = visibleFields(collection).filter(
    (field) =>
      field.name !== collection.titleField &&
      field.name !== collection.doneField &&
      field.name !== omitField,
  );

  const preferred = new Set(collection.summary);

  const priority = (field: FieldDef) =>
    preferred.has(field.name) ? 0 : field.type === "enum" ? 1 : field.type === "date" ? 2 : 3;

  const concise = candidates.filter(
    (field) =>
      field.type !== "number" &&
      (preferred.has(field.name) || field.type === "enum" || field.type === "date"),
  );

  return (concise.length ? concise : candidates)
    .toSorted((a, b) => priority(a) - priority(b))
    .slice(0, limit);
}

/** Below this share of filled cells a column is mostly dashes and stays behind "Show all fields". */
const WORTH_A_COLUMN = 0.5;

/** The table's columns: what the overview says, contact details and measures, without the empty ones. */
export function tableFields(collection: Collection, items: ItemSummary[]): FieldDef[] {
  const main = overviewFields(collection, undefined, 5);
  const email = collection.fields.filter((field) => field.name === "email");
  const extra = isPublication(collection) ? metricFields(collection, items) : email;

  const worth = [...main, ...extra].filter(
    (field) => items.length === 0 || filled(items, field.name) >= WORTH_A_COLUMN,
  );

  return worth.length ? worth : main;
}

/** The first measures most items have: impressions, reactions, pages… */
export function metricFields(collection: Collection, items: ItemSummary[]): FieldDef[] {
  return visibleFields(collection)
    .filter((field) => field.type === "number" && filled(items, field.name) >= 0.3)
    .slice(0, 3);
}

export function isPublication(collection: Collection): boolean {
  return collection.fields.filter((field) => field.type === "number").length >= 3;
}
