import { parseDocument } from "yaml";

import type { Scalar, WritableValue } from "@brain/shared";

function isString(value: Scalar): value is string {
  return typeof value === "string";
}

export function formatScalar(value: Scalar): string {
  if (value === null || value === "") {
    return "";
  }

  if (!isString(value)) {
    return String(value);
  }

  if (
    value.trim() !== value ||
    /[\r\n]/.test(value) ||
    value.includes(": ") ||
    value.includes(" #") ||
    /^(?:[[{"'#&*!|>%@`]|[-?] )/.test(value) ||
    value.endsWith(":")
  ) {
    return JSON.stringify(value);
  }

  const document = parseDocument(`key: ${value}\n`, { schema: "core", version: "1.2" });

  return document.errors.length === 0 && document.get("key") === value
    ? value
    : JSON.stringify(value);
}

export function formatEntry(key: string, value: WritableValue, eol: "\n" | "\r\n"): string {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return `${key}: []${eol}`;
    }

    const lines = value.map((item) => {
      const text = isString(item) ? JSON.stringify(item) : formatScalar(item);

      return `  -${text === "" ? "" : ` ${text}`}${eol}`;
    });

    return `${key}:${eol}${lines.join("")}`;
  }

  const text = formatScalar(value);

  return `${key}:${text === "" ? "" : ` ${text}`}${eol}`;
}
