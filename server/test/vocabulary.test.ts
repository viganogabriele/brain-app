import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vite-plus/test";

/**
 * The app is generic by construction (SPEC §1.3, §1.7): no source file may name a folder, field, status
 * or person of any particular vault. UI category labels are allowed in the web layer;
 * the owner's identifiers remain forbidden everywhere.
 */
const BANNED: RegExp[] = [
  /linkedin/i,
  /example-org/i,
  /last_contact/i,
  /about_me/i,
  /memories/i,
  /exampleowner/i,
  /examplesurname/i,
  /example-vault-name/i,
  /example-role/i,
  /brain\.py/i,
  /\bcv\.md\b/i,
];

// These are valid UI categories; data and server code must remain vault-agnostic.
const DATA_CATEGORIES: RegExp[] = [
  /\bpeople\b/,
  /\bideas\b/,
  /\bposts\b/,
  /\bprojects\b/,
  /(?<![\w/])events\//,
  /["'`]events["'`]/,
];

const ROOT = join(import.meta.dirname, "..", "..");
const SOURCES = ["server/src", "server/test", "web/src", "web/test", "shared/src", "shared/test"];
const SELF = "server/test/vocabulary.test.ts";

function walk(dir: string): string[] {
  let entries: string[];

  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }

  return entries.flatMap((name) => {
    const full = join(dir, name);

    if (name === "node_modules" || name === "dist") {
      return [];
    }

    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("vault vocabulary", () => {
  it("appears nowhere in server, web or shared source", () => {
    const hits: string[] = [];

    for (const file of SOURCES.flatMap((dir) => walk(join(ROOT, dir)))) {
      const rel = relative(ROOT, file);

      if (rel === SELF || !/\.(ts|tsx|css|html|json)$/.test(rel)) {
        continue;
      }

      const lines = readFileSync(file, "utf8").split("\n");

      for (const [index, line] of lines.entries()) {
        for (const pattern of [...BANNED, ...(rel.startsWith("web/") ? [] : DATA_CATEGORIES)]) {
          if (pattern.test(line)) {
            hits.push(`${rel}:${index + 1}: ${pattern.source}: ${line.trim()}`);
          }
        }
      }
    }

    expect(hits).toEqual([]);
  });
});
