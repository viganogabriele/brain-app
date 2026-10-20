import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import type { FieldValue, WritableValue } from "@brain/shared";

import { parseFrontmatter } from "../../src/vault/frontmatter.ts";
import { setField } from "../../src/writer/set-field.ts";

const roots = [join(import.meta.dirname, "../../../examples/vault")];

if (process.env.BRAIN_TEST_VAULT) {
  roots.push(process.env.BRAIN_TEST_VAULT);
}

const values: WritableValue[] = [
  "plain word",
  "description: detail",
  ["[[one]]", "[[two]]"],
  [],
  42.5,
  true,
  null,
  "caffè 東京 🍞",
];

function isNested(value: FieldValue | undefined): value is { raw: string } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

for (const [rootIndex, root] of roots.entries()) {
  const paths = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".md"))
    .toSorted();

  describe(`surgical writes in vault ${rootIndex + 1}`, () => {
    it.each(paths)("preserves all unowned bytes and values in %s", (path) => {
      const content = readFileSync(join(root, path), "utf8");
      const before = parseFrontmatter(content);
      let newKey = "writer_probe";

      while (Object.hasOwn(before.fields, newKey)) {
        newKey += "_";
      }

      const keys = [...before.entries.map((entry) => entry.key), newKey];

      for (const key of keys) {
        const original = before.fields[key];

        for (const value of values) {
          const outcome = setField(content, key, value);

          if (before.present && !before.ok) {
            expect(outcome).toEqual({
              ok: false,
              refusal: {
                code: "invalid",
                message: `The frontmatter cannot be edited safely: ${before.error}`,
              },
            });

            continue;
          }

          if (isNested(original)) {
            expect(outcome).toEqual({
              ok: false,
              refusal: { code: "readonly", message: "Nested values are edited through the chat" },
            });

            continue;
          }

          expect(outcome.ok).toBe(true);

          if (!outcome.ok) {
            throw new Error(outcome.refusal.message);
          }

          const after = parseFrontmatter(outcome.content);

          expect(after.ok).toBe(true);
          expect(after.fields[key]).toEqual(value);

          for (const [other, previous] of Object.entries(before.fields)) {
            if (other !== key) {
              expect(after.fields[other]).toEqual(previous);
            }
          }

          const oldEntry = before.entries.find((entry) => entry.key === key);
          const newEntry = after.entries.find((entry) => entry.key === key);

          expect(newEntry).toBeDefined();

          if (!newEntry) {
            throw new Error("Written key has no source range");
          }

          const written = outcome.content.slice(newEntry.range.start, newEntry.range.end);

          expect(written.endsWith(before.eol)).toBe(true);
          expect(written.replaceAll(before.eol, "")).not.toMatch(/[\r\n]/);

          if (before.present) {
            const range = oldEntry?.range ?? { start: before.closeStart, end: before.closeStart };
            const delta = outcome.content.length - content.length;

            expect(Buffer.from(outcome.content.slice(0, range.start))).toEqual(
              Buffer.from(content.slice(0, range.start)),
            );
            expect(Buffer.from(outcome.content.slice(range.end + delta))).toEqual(
              Buffer.from(content.slice(range.end)),
            );
            expect(newEntry.range.start).toBe(range.start);
            expect(newEntry.range.end).toBe(range.end + delta);
          } else {
            expect(outcome.content.startsWith(`---${before.eol}`)).toBe(true);
            expect(outcome.content.slice(0, after.block.end).endsWith(`---${before.eol}`)).toBe(
              true,
            );
            expect(Buffer.from(outcome.content.slice(after.block.end))).toEqual(
              Buffer.from(content),
            );
            expect(after.entries.map((entry) => entry.key)).toEqual([key]);
          }

          if (original !== undefined) {
            const restored = setField(outcome.content, key, original);

            expect(restored.ok).toBe(true);

            if (!restored.ok) {
              throw new Error(restored.refusal.message);
            }

            const restoredFields = parseFrontmatter(restored.content).fields;

            expect(restoredFields[key]).toEqual(original === "" ? null : original);

            for (const [other, previous] of Object.entries(before.fields)) {
              if (other !== key) {
                expect(restoredFields[other]).toEqual(previous);
              }
            }
          }
        }
      }
    });
  });
}
