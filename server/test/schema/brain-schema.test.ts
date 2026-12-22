import { describe, expect, it } from "vite-plus/test";

import { parseBrainSchema, parseVaultRules, rulesOf } from "../../src/schema/brain-schema.ts";
import { exampleSchemaText } from "./fixtures.ts";

describe("brain schema", () => {
  it("reads the example and its rules", () => {
    const { schema, error } = parseBrainSchema(exampleSchemaText());

    expect(error).toBeNull();
    expect(schema?.collections?.books?.folder).toBe("reading/books");
    expect(rulesOf(schema)).toEqual({
      ignore: ["tools/**"],
      private: ["journal/diary.md"],
      readonly: ["notes/manifesto.md"],
    });
  });

  it.each([
    "{",
    '{"order":"x"}',
    '{"collections":{"sample":{"views":[{"type":"pie"}]}}}',
    "null",
    "[]",
  ])("rejects invalid input %s", (text) => {
    const result = parseBrainSchema(text);

    expect(result.schema).toBeNull();
    expect(result.error).toBeTruthy();
    expect(result.error).not.toMatch(/[\r\n]/);
  });

  it("reads the glob lists of a schema that is wrong elsewhere, and only of a readable one", () => {
    const text = '{"private":["journal/**"],"readonly":["a.md"],"collections":{"x":{"views":3}}}';

    expect(parseBrainSchema(text).schema).toBeNull();
    expect(parseVaultRules(text)).toEqual({
      ignore: [],
      private: ["journal/**"],
      readonly: ["a.md"],
    });
    expect(parseVaultRules(null)).toEqual({ ignore: [], private: [], readonly: [] });

    for (const broken of ["{", "null", "[]", '{"private":"journal"}', '{"private":["a",1]}'])
      expect(parseVaultRules(broken)).toBeNull();
  });

  it("allows absent keys, ignores unknown keys, and handles a missing file", () => {
    expect(parseBrainSchema(null)).toEqual({ schema: null, error: null });
    expect(parseBrainSchema('{"extra":true,"collections":{"sample":{"extra":1}}}')).toEqual({
      schema: { collections: { sample: {} } },
      error: null,
    });
    expect(rulesOf(null)).toEqual({ ignore: [], private: [], readonly: [] });
    expect(rulesOf({ ignore: ["draft/**"] })).toEqual({
      ignore: ["draft/**"],
      private: [],
      readonly: [],
    });
  });
});
