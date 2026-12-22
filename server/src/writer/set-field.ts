import { WritableValueSchema } from "@brain/shared";
import { isMap, parseDocument } from "yaml";

import type { FieldValue, WritableValue } from "@brain/shared";

import { parseFrontmatter } from "../vault/frontmatter.ts";
import { formatEntry } from "./format.ts";

export type WriteRefusal = { code: "readonly" | "invalid"; message: string };

export type WriteOutcome = { ok: true; content: string } | { ok: false; refusal: WriteRefusal };

function isNested(value: FieldValue | undefined): value is { raw: string } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function valuesEqual(left: FieldValue | undefined, right: FieldValue | undefined): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => item === right[index]);
  }

  return left === right || (isNested(left) && isNested(right) && left.raw === right.raw);
}

function trailingComment(text: string): string {
  const document = parseDocument(text, { schema: "core", keepSourceTokens: true });
  const pair = isMap(document.contents) ? document.contents.items[0]?.srcToken : undefined;
  const value = pair?.value;

  const end =
    value?.type === "block-scalar" ? value.props : value && "end" in value ? (value.end ?? []) : [];

  const comment = [...(pair?.sep ?? []), ...end].find((token) => token.type === "comment");

  if (!comment || comment.type !== "comment") {
    return "";
  }

  const space = text.slice(0, comment.offset).match(/(?<![\t ])[\t ]*$/)?.[0] ?? "";

  return space + comment.source;
}

export function setField(content: string, key: string, value: WritableValue): WriteOutcome {
  if (!/^[A-Za-z_][\w-]*$/.test(key)) {
    return { ok: false, refusal: { code: "invalid", message: "Invalid field name" } };
  }

  if (!WritableValueSchema.safeParse(value).success) {
    return {
      ok: false,
      refusal: {
        code: "invalid",
        message: "Field values must be scalars or lists of finite scalars",
      },
    };
  }

  const before = parseFrontmatter(content);

  if (before.present && !before.ok) {
    return {
      ok: false,
      refusal: {
        code: "invalid",
        message: `The frontmatter cannot be edited safely: ${before.error}`,
      },
    };
  }

  const entry = before.entries.find((item) => item.key === key);

  if (entry && isNested(before.fields[key])) {
    return {
      ok: false,
      refusal: { code: "readonly", message: "Edit nested values in Markdown source" },
    };
  }

  const { eol } = before;
  let replacement = formatEntry(key, value, eol);
  const start = entry?.range.start ?? (before.present ? before.closeStart : 0);
  const end = entry?.range.end ?? start;

  if (
    entry &&
    entry.lines.end === entry.lines.start + 1 &&
    !replacement.slice(0, -eol.length).includes("\n")
  ) {
    const comment = trailingComment(content.slice(start, end));

    replacement = replacement.slice(0, -eol.length) + comment + eol;
  }

  if (!before.present) {
    replacement = `---${eol}${replacement}---${eol}`;
  }

  const result = content.slice(0, start) + replacement + content.slice(end);
  const after = parseFrontmatter(result);
  const intended = value === "" ? null : value;

  const otherKeysUnchanged = Object.entries(before.fields).every(
    ([other, previous]) => other === key || valuesEqual(after.fields[other], previous),
  );

  if (
    !after.ok ||
    !Object.hasOwn(after.fields, key) ||
    !valuesEqual(after.fields[key], intended) ||
    !otherKeysUnchanged ||
    result.slice(0, start) !== content.slice(0, start) ||
    result.slice(start + replacement.length) !== content.slice(end)
  ) {
    return { ok: false, refusal: { code: "invalid", message: `Could not write ${key} safely` } };
  }

  return { ok: true, content: result };
}
