import { z } from "zod";

import type { FieldValue, WritableValue } from "@brain/shared";

import type { WriteOutcome } from "./set-field.ts";

import { parseFrontmatter } from "../vault/frontmatter.ts";
import { setField } from "./set-field.ts";

export function isPlaceholder(value: FieldValue): boolean {
  const text = z.string().safeParse(value);

  return (
    text.success &&
    (["YYYY", "YYYY-MM", "YYYY-MM-DD"].includes(text.data) || text.data.includes("|"))
  );
}

export function createItemContent(
  template: string | null,
  fields: Record<string, WritableValue>,
  declaredFields: string[],
): WriteOutcome {
  let content = template ?? "---\n---\n";
  const parsed = parseFrontmatter(content);

  if (parsed.present && !parsed.ok) {
    return {
      ok: false,
      refusal: {
        code: "invalid",
        message: `The frontmatter cannot be edited safely: ${parsed.error}`,
      },
    };
  }

  const emptyKeys =
    template === null
      ? declaredFields
      : Object.entries(parsed.fields).flatMap(([key, value]) =>
          isPlaceholder(value) ? [key] : [],
        );

  for (const key of emptyKeys) {
    if (Object.hasOwn(fields, key)) {
      continue;
    }

    const outcome = setField(content, key, null);

    if (!outcome.ok) {
      return outcome;
    }

    content = outcome.content;
  }

  for (const [key, value] of Object.entries(fields)) {
    const outcome = setField(content, key, value);

    if (!outcome.ok) {
      return outcome;
    }

    content = outcome.content;
  }

  return { ok: true, content };
}
