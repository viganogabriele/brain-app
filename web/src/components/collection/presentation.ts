import type { Collection, FieldDef, FieldValue } from "@brain/shared";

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

/** The date field that places items on the agenda, if the collection has one. */
export function agendaField(collection: Collection): FieldDef | undefined {
  const calendar = collection.views.find((view) => view.type === "calendar");

  return (
    collection.fields.find(
      (field) => calendar?.type === "calendar" && field.name === calendar.field,
    ) ?? collection.fields.find((field) => field.type === "date" && field.agenda)
  );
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

export function overviewFields(collection: Collection, omitField?: string): FieldDef[] {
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
    .slice(0, 3);
}

export function isPublication(collection: Collection): boolean {
  return collection.fields.filter((field) => field.type === "number").length >= 3;
}
