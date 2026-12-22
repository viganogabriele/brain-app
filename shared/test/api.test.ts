import { describe, expect, it } from "vite-plus/test";

import {
  DocumentRequestSchema,
  MAX_DOCUMENT_BYTES,
  utf8Length,
  WriteSourceRequestSchema,
} from "../src/api.ts";

const accepts = (content: string) => [
  DocumentRequestSchema.safeParse({ name: "a", content }).success,
  WriteSourceRequestSchema.safeParse({ path: "a.md", baseHash: "x", content }).success,
];

describe("document size", () => {
  it("is counted in UTF-8 bytes", () => {
    expect(["", "a", "é", "東", "🍞", "a🍞é"].map(utf8Length)).toEqual([0, 1, 2, 3, 4, 7]);
  });

  it("is capped wherever a request carries a whole document", () => {
    expect(accepts("x".repeat(MAX_DOCUMENT_BYTES))).toEqual([true, true]);
    expect(accepts("x".repeat(MAX_DOCUMENT_BYTES + 1))).toEqual([false, false]);
    expect(accepts("é".repeat(MAX_DOCUMENT_BYTES / 2 + 1))).toEqual([false, false]);
    expect(accepts("a\0")).toEqual([false, true]);
  });
});
