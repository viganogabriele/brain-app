import type { FieldType, FieldValue } from "@brain/shared";
import { describe, expect, it } from "vite-plus/test";

import { inferFieldType } from "../../src/schema/infer.ts";

const cases: { values: FieldValue[]; type: FieldType }[] = [
  { values: [true, false], type: "boolean" },
  { values: [1, 2.5, 2026], type: "number" },
  { values: ["2026"], type: "date" },
  { values: ["2026-02"], type: "date" },
  { values: ["2026-02-28"], type: "date" },
  { values: [2026, "2025-03", "2024-02-29"], type: "date" },
  { values: [42, "2026-02"], type: "text" },
  { values: ["2026-02-30"], type: "text" },
  { values: ["[[sample]]", "[[folder/sample#Heading|Alias]]"], type: "link" },
  { values: ["prefix [[sample]]"], type: "text" },
  { values: ["[[sample]] [[other]]"], type: "text" },
  { values: [["sample"], "other"], type: "list" },
  { values: [[true, 1]], type: "list" },
  { values: [{ raw: "nested: true" }], type: "text" },
  { values: [true, 1], type: "text" },
  { values: ["sample", "other"], type: "text" },
  { values: [], type: "text" },
  { values: [null, "", []], type: "text" },
  { values: [null, "", [], false], type: "boolean" },
];

describe("inferFieldType", () => {
  it.each(cases)("infers $type from $values", ({ values, type }) => {
    expect(inferFieldType(values)).toBe(type);
  });
});
