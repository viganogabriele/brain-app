import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { FieldValueSchema, ScalarSchema, slugOf } from "@brain/shared";
import type { Fields } from "@brain/shared";
import { parseDocument, stringify } from "yaml";
import { z } from "zod";

import type { ScanResult, VaultFile } from "../../src/vault/types.ts";

export const vaultRoot = join(import.meta.dirname, "../../../examples/vault");

export function fixtureFile(path: string, content: string): VaultFile {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
  const fields: Fields = {};
  let ok = false;

  if (match) {
    const document = parseDocument(match[1] ?? "");
    const mapping = z.record(z.string(), z.unknown()).safeParse(document.toJS());

    if (document.errors.length === 0 && mapping.success) {
      ok = true;

      for (const [key, value] of Object.entries(mapping.data)) {
        const scalar = ScalarSchema.safeParse(value);
        const list = z.array(ScalarSchema).safeParse(value);

        fields[key] = FieldValueSchema.parse(
          scalar.success ? scalar.data : list.success ? list.data : { raw: stringify(value) },
        );
      }
    }
  }

  return {
    path,
    slug: slugOf(path),
    content,
    body: content.slice(match?.[0].length ?? 0),
    hash: "fixture",
    frontmatter: {
      present: content.startsWith("---\n"),
      ok,
      error: ok ? null : "No valid mapping",
      fields,
      entries: Object.keys(fields).map((key) => ({
        key,
        range: { start: 0, end: 0 },
        lines: { start: 0, end: 0 },
      })),
      block: { start: 0, end: match?.[0].length ?? 0 },
      closeStart: -1,
      eol: "\n",
    },
    links: [],
    isPrivate: fields.private === true,
    isReadonly: false,
    isTemplate: /^(?:_.*|template)\.md$/.test(path.slice(path.lastIndexOf("/") + 1)),
    mtimeMs: 0,
  };
}

export function fixtureScan(): ScanResult {
  const scan: ScanResult = { items: [], templates: [] };

  function visit(folder: string): void {
    for (const entry of readdirSync(join(vaultRoot, folder), { withFileTypes: true })) {
      if (entry.name.startsWith(".")) {
        continue;
      }

      const path = folder ? `${folder}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.name.endsWith(".md")) {
        const file = fixtureFile(path, readFileSync(join(vaultRoot, path), "utf8"));

        (file.isTemplate ? scan.templates : scan.items).push(file);
      }
    }
  }

  visit("");
  scan.items = scan.items.toSorted((left, right) => left.path.localeCompare(right.path));
  scan.templates = scan.templates.toSorted((left, right) => left.path.localeCompare(right.path));

  return scan;
}

export function exampleSchemaText(): string {
  return readFileSync(join(vaultRoot, ".brain/schema.json"), "utf8");
}
