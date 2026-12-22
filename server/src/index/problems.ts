import { createHash } from "node:crypto";
import { parseVaultDate, parseWikilinks } from "@brain/shared";
import type { FieldType, FieldValue, Problem, ProblemKind } from "@brain/shared";
import type { BrainSchema } from "../schema/brain-schema.ts";
import { isNonEmpty } from "../schema/infer.ts";
import type { VaultFile, VaultModel } from "../vault/types.ts";

export function problem(
  kind: ProblemKind,
  path: string | null,
  message: string,
  field: string | null = null,
  line: number | null = null,
): Problem {
  const id = createHash("sha256")
    .update(JSON.stringify([kind, path, field, message]))
    .digest("hex");

  return { id, kind, path, message, field, line };
}

function isString(value: FieldValue): value is string {
  return typeof value === "string";
}

function isNumber(value: FieldValue): value is number {
  return typeof value === "number";
}

function isBoolean(value: FieldValue): value is boolean {
  return typeof value === "boolean";
}

function matchesType(value: FieldValue, type: FieldType): boolean {
  switch (type) {
    case "text":
    case "enum":
      return isString(value);
    case "number":
      return isNumber(value);
    case "boolean":
      return isBoolean(value);
    case "date":
      return (
        (isString(value) ||
          (isNumber(value) && Number.isInteger(value) && value >= 1000 && value <= 9999)) &&
        parseVaultDate(String(value)) !== null
      );
    case "list":
      return Array.isArray(value);
    case "link":
      return isString(value) && parseWikilinks(value).some((link) => link.raw === value);
  }

  return false;
}

/** The 1-based line of an offset, for many offsets of one text. */
function lineCounter(text: string): (offset: number) => number {
  let starts: number[] | undefined;

  return (offset) => {
    if (!starts) {
      starts = [0];

      for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1))
        starts.push(at + 1);
    }

    let low = 0;
    let high = starts.length;

    while (low < high) {
      const middle = (low + high) >> 1;

      if ((starts[middle] ?? 0) <= offset) low = middle + 1;
      else high = middle;
    }

    return low;
  };
}

export function genericProblems(
  files: VaultFile[],
  model: VaultModel,
  schema: BrainSchema | null,
  resolve: (target: string) => string | null,
  sources?: Map<string, VaultFile>,
): Problem[] {
  const result: Problem[] = [];
  const slugs = new Map<string, VaultFile[]>();

  for (const file of files) {
    const key = file.slug.toLowerCase();
    const group = slugs.get(key) ?? [];
    group.push(file);
    slugs.set(key, group);
  }

  for (const file of files) {
    const add = (
      kind: ProblemKind,
      message: string,
      field: string | null = null,
      line: number | null = null,
    ) => result.push(problem(kind, file.path, message, field, line));

    const source = sources?.get(file.path) ?? file;

    if (file.frontmatter.error) add("frontmatter", file.frontmatter.error);
    const duplicates = slugs.get(file.slug.toLowerCase()) ?? [];

    if (duplicates.length > 1)
      add("duplicate-slug", `Slug "${file.slug}" is used by ${duplicates.length} files`);

    const entries = new Map(file.frontmatter.entries.map((entry) => [entry.key, entry]));
    const lineAt = lineCounter(source.content);
    const cursors = new Map<string | null, { text: string; start: number; at: number }>();

    for (const link of file.links) {
      if (!link.target || resolve(link.target)) continue;
      let cursor = cursors.get(link.field);

      if (!cursor) {
        const range = link.field === null ? undefined : entries.get(link.field)?.range;
        const start = link.field === null ? file.frontmatter.block.end : (range?.start ?? 0);
        cursor = { text: source.content.slice(start, range?.end), start, at: 0 };
        cursors.set(link.field, cursor);
      }

      const found = cursor.text.indexOf(link.raw, cursor.at);
      const offset = cursor.start + (found < 0 ? cursor.at : found);

      if (found >= 0) cursor.at = found + link.raw.length;
      add("unresolved-link", `Unresolved link [[${link.target}]]`, link.field, lineAt(offset));
    }

    const name = model.collectionOf(file.path);
    const collection = model.collections.find((candidate) => candidate.name === name);
    const declaration = name ? schema?.collections?.[name] : undefined;

    for (const field of collection?.fields ?? []) {
      const value = file.frontmatter.fields[field.name];

      const line = (entries.get(field.name)?.lines.start ?? -1) + 1 || null;

      if (!isNonEmpty(value)) {
        if (field.required)
          add("missing-required", `Missing required field "${field.name}"`, field.name, line);
        continue;
      }

      if (declaration?.fields?.[field.name]?.type && !matchesType(value, field.type)) {
        add("wrong-type", `Expected ${field.type}`, field.name, line);
      } else if (field.type === "enum" && isString(value) && !field.values?.includes(value)) {
        add(
          "enum-value",
          `"${value}" is not one of ${(field.values ?? []).join(", ")}`,
          field.name,
          line,
        );
      }
    }
  }

  if (model.schemaError)
    result.push(problem("frontmatter", ".brain/schema.json", model.schemaError));

  return result;
}

export function checkProblems(lines: string[], files: Map<string, VaultFile>): Problem[] {
  return lines.flatMap((line) => {
    const message = line.trim();

    if (!message) return [];
    const token = /^([^\s:]+)(?=:|\s)/.exec(line.trimStart())?.[1];

    if (token && files.get(token)?.isTemplate) return [];

    return [problem("check", token && files.has(token) ? token : null, message)];
  });
}
