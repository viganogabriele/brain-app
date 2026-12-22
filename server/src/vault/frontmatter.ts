import { ScalarSchema } from "@brain/shared";
import { isMap, isScalar, parseDocument, visit } from "yaml";
import { z } from "zod";

import type { FieldValue } from "@brain/shared";
import type { Document } from "yaml";

import type { ParsedFrontmatter } from "./types.ts";

interface SourceLine {
  text: string;
  start: number;
  end: number;
}

/** Far more than any page needs: what is written to be slow to parse has to stay small. */
const MAX_BLOCK = 64 * 1024;

const FlatValueSchema = z.union([ScalarSchema, z.array(ScalarSchema)]);
const MappingSchema = z.map(z.string(), z.unknown());

function sourceLines(content: string): SourceLine[] {
  const lines: SourceLine[] = [];

  for (const match of content.matchAll(/[^\n]*(?:\n|$)/g)) {
    if (match[0] === "") {
      continue;
    }

    lines.push({
      text: match[0].replace(/\r?\n$/, ""),
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  return lines;
}

function entryEnd(lines: SourceLine[], first: number, close: number): number {
  let end = first + 1;
  let next = end;

  while (next < close) {
    const line = lines[next];

    if (!line) {
      break;
    }

    if (/^\s*$/.test(line.text)) {
      next += 1;
      continue;
    }

    if (!/^[\t -]/.test(line.text)) {
      break;
    }

    next += 1;
    end = next;
  }

  return end;
}

function checkUniqueKeys(document: Document): void {
  visit(document, {
    Map(_, map) {
      const seen = new Set<unknown>();

      for (const { key } of map.items) {
        const value = isScalar(key) ? key.value : key;

        if (seen.has(value)) throw new Error("Map keys must be unique");
        seen.add(value);
      }
    },
  });
}

export function parseFrontmatter(content: string): ParsedFrontmatter {
  const lines = sourceLines(content);
  const first = lines[0];

  const result: ParsedFrontmatter = {
    present: false,
    ok: false,
    error: null,
    fields: {},
    entries: [],
    block: { start: 0, end: 0 },
    closeStart: -1,
    eol: first && content.slice(0, first.end).endsWith("\r\n") ? "\r\n" : "\n",
  };

  if (!first || !/^---[\t ]*$/.test(first.text.replace(/^\uFEFF/, ""))) {
    return result;
  }

  result.present = true;

  const close = lines.findIndex((line, index) => index > 0 && line.text.trimEnd() === "---");
  const closing = lines[close];

  if (!closing) {
    result.error = "Unclosed frontmatter block";

    return result;
  }

  result.block.end = closing.end;
  result.closeStart = closing.start;

  try {
    if (closing.start - first.end > MAX_BLOCK) throw new Error("Frontmatter is larger than 64 KiB");

    const document = parseDocument(content.slice(first.end, closing.start), {
      version: "1.2",
      schema: "core",
      stringKeys: true,
      // The parser compares every key with all the others; `checkUniqueKeys` does it at once.
      uniqueKeys: false,
    });

    const error = document.errors[0];

    if (error) {
      throw error;
    }

    checkUniqueKeys(document);

    if (document.contents === null) {
      result.ok = true;

      return result;
    }

    if (!isMap(document.contents)) {
      throw new Error("Frontmatter must be a mapping");
    }

    const values = MappingSchema.parse(document.toJS({ mapAsMap: true }));
    const fields = new Map<string, FieldValue>();
    const lineAt = new Map(lines.slice(0, close).map((line, at) => [line.start, at]));

    for (const pair of document.contents.items) {
      if (!isScalar(pair.key) || !pair.key.range) {
        throw new Error("Frontmatter keys must be inline scalars");
      }

      const key = z.string().parse(pair.key.value);
      const start = first.end + pair.key.range[0];
      const lineIndex = lineAt.get(start) ?? -1;
      const line = lines[lineIndex];
      const keyEnd = first.end + pair.key.range[1];

      if (!line || !/^[\t ]*:/.test(content.slice(keyEnd, line.end))) {
        throw new Error("Frontmatter keys must start at column zero and be followed by a colon");
      }

      const endLine = entryEnd(lines, lineIndex, close);
      const end = lines[endLine - 1]?.end ?? line.end;
      const previous = result.entries.at(-1);

      if (previous && previous.range.end > start) {
        throw new Error("Frontmatter key ranges overlap");
      }

      const valueEnd = first.end + (pair.value?.range?.[1] ?? pair.key.range[1]);

      if (valueEnd > end && content.slice(end, valueEnd).trim() !== "") {
        throw new Error("Frontmatter value extends beyond its key's lines");
      }

      result.entries.push({
        key,
        range: { start, end },
        lines: { start: lineIndex, end: endLine },
      });

      const flat = FlatValueSchema.safeParse(values.get(key));
      const valueStart = first.end + (pair.value?.range?.[0] ?? pair.key.range[1] + 1);
      const rawStart = valueStart >= line.end ? line.end : valueStart;

      fields.set(key, flat.success ? flat.data : { raw: content.slice(rawStart, end) });
    }

    result.fields = Object.fromEntries(fields);
    result.ok = true;
  } catch (error) {
    result.error = error instanceof Error ? error.message : "Invalid frontmatter";
    result.fields = {};
    result.entries = [];
  }

  return result;
}
