import { parseVaultDate, parseWikilinks } from "@brain/shared";
import type { FieldType, FieldValue } from "@brain/shared";

export function isNonEmpty(value: FieldValue | undefined): value is Exclude<FieldValue, null> {
  return (
    value !== undefined &&
    value !== null &&
    value !== "" &&
    (!Array.isArray(value) || value.length > 0)
  );
}

function isBoolean(value: FieldValue): value is boolean {
  return typeof value === "boolean";
}

function isNumber(value: FieldValue): value is number {
  return typeof value === "number";
}

function isString(value: FieldValue): value is string {
  return typeof value === "string";
}

export function inferFieldType(values: FieldValue[]): FieldType {
  const filled = values.filter(isNonEmpty);

  if (filled.length === 0) {
    return "text";
  }

  if (filled.some(Array.isArray)) {
    return "list";
  }

  if (filled.every(isBoolean)) {
    return "boolean";
  }

  if (filled.every(isNumber)) {
    return "number";
  }

  if (
    filled.every(
      (value) =>
        (isString(value) && parseVaultDate(value) !== null) ||
        (isNumber(value) && Number.isInteger(value) && value >= 1000 && value <= 9999),
    )
  ) {
    return "date";
  }

  if (
    filled.every((value) => {
      if (!isString(value)) {
        return false;
      }

      const links = parseWikilinks(value);

      return links.length === 1 && links[0]?.raw === value;
    })
  ) {
    return "link";
  }

  return "text";
}
