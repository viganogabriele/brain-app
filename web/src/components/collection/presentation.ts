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

export function fieldLabel(name: string): string {
  return name.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function isPeople(collection: Collection): boolean {
  return collection.icon === "users" || collection.titleField === "name";
}

export function isEventCollection(collection: Collection): boolean {
  return (
    collection.icon === "calendar-days" ||
    (!collection.doneField && collection.views.some((view) => view.type === "calendar"))
  );
}

export function visibleFields(collection: Collection): FieldDef[] {
  return collection.fields.filter(
    (field) => !["private", "language", "lang", "slug"].includes(field.name),
  );
}

export function overviewFields(collection: Collection): FieldDef[] {
  const candidates = visibleFields(collection).filter(
    (field) => field.name !== collection.titleField && field.name !== collection.doneField,
  );

  const preferred = new Set(collection.summary);

  const priority = (field: FieldDef) =>
    preferred.has(field.name) ? 0 : field.type === "enum" ? 1 : field.type === "date" ? 2 : 3;

  const concise = candidates.filter(
    (field) =>
      field.type !== "number" &&
      (preferred.has(field.name) ||
        field.type === "enum" ||
        field.type === "date" ||
        (isPeople(collection) && ["role", "org", "company"].includes(field.name))),
  );

  return (concise.length ? concise : candidates)
    .toSorted((a, b) => priority(a) - priority(b))
    .slice(0, 3);
}

export function isPublication(collection: Collection): boolean {
  return collection.fields.filter((field) => field.type === "number").length >= 3;
}

export function collectionDescription(collection: Collection): string {
  if (isPeople(collection))
    return "Your people, their context, and your next conversation. Click a pencil to edit a cell.";

  if (isEventCollection(collection)) return "Dates, places, and the people you met along the way.";

  if (collection.doneField) return "A clear place for what needs to get done.";

  if (isPublication(collection))
    return "Your published work. Open a post for its story and full metrics.";

  if (collection.views[0]?.type === "board")
    return "Track progress and open a card for its context and connections.";

  return "A focused overview. Open an item for the full picture.";
}
