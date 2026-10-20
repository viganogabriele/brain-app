import { describe, expect, it } from "vite-plus/test";
import { parseDocument } from "yaml";

import type { Scalar, WritableValue } from "@brain/shared";

import { formatEntry, formatScalar } from "../../src/writer/format.ts";

const scalars: [Scalar, string][] = [
  ["design", "design"],
  ["Head of data", "Head of data"],
  ["Designer: product", '"Designer: product"'],
  ["[[slug]]", '"[[slug]]"'],
  ["true", '"true"'],
  ["false", '"false"'],
  ["12", '"12"'],
  ["2026-10-20", "2026-10-20"],
  ["null", '"null"'],
  ["~", '"~"'],
  ["0x1", '"0x1"'],
  ["1e3", '"1e3"'],
  ["caffè 東京 🍞", "caffè 東京 🍞"],
  ["first\nsecond", '"first\\nsecond"'],
  [" leading", '" leading"'],
  ["trailing ", '"trailing "'],
  ["#tag", '"#tag"'],
  ["a #b", '"a #b"'],
  ["x:", '"x:"'],
  ["- item", '"- item"'],
  ["? item", '"? item"'],
  ["{a: b}", '"{a: b}"'],
  ['"quote"', '"\\"quote\\""'],
  ["'quote'", "\"'quote'\""],
  ["&anchor", '"&anchor"'],
  ["*alias", '"*alias"'],
  ["!tag", '"!tag"'],
  ["|text", '"|text"'],
  [">text", '">text"'],
  ["%text", '"%text"'],
  ["@text", '"@text"'],
  ["`text", '"`text"'],
  ["a\\b", "a\\b"],
  ["a\rb", '"a\\rb"'],
  ["a\u0000b", "a\u0000b"],
  ["", ""],
  [null, ""],
  [true, "true"],
  [false, "false"],
  [12, "12"],
  [-1.25, "-1.25"],
  [1e21, "1e+21"],
];

describe("formatScalar", () => {
  it.each(scalars)("formats %j as %s", (value, expected) => {
    expect(formatScalar(value)).toBe(expected);
  });
});

describe("formatEntry", () => {
  it.each(scalars)("writes a scalar line for %j", (value, expected) => {
    const text = formatEntry("value", value, "\n");

    expect(text).toBe(`value:${expected === "" ? "" : ` ${expected}`}\n`);
    const document = parseDocument(text, { schema: "core" });

    expect(document.errors).toEqual([]);
    expect(document.toJS()).toEqual({ value: value === "" ? null : value });
  });

  const lists: [WritableValue, string][] = [
    [[], "value: []\n"],
    [["[[one]]", "[[two|alias]]"], 'value:\n  - "[[one]]"\n  - "[[two|alias]]"\n'],
    [["design", "true", ""], 'value:\n  - "design"\n  - "true"\n  - ""\n'],
    [[1, -2, 3.5], "value:\n  - 1\n  - -2\n  - 3.5\n"],
    [[true, false, null], "value:\n  - true\n  - false\n  -\n"],
    [["line\nbreak", 2, false], 'value:\n  - "line\\nbreak"\n  - 2\n  - false\n'],
  ];

  it.each(lists)("writes a list %j", (value, expected) => {
    expect(formatEntry("value", value, "\n")).toBe(expected);
    expect(parseDocument(expected, { schema: "core" }).toJS()).toEqual({ value });
    expect(formatEntry("value", value, "\r\n")).toBe(expected.replaceAll("\n", "\r\n"));
  });

  it("uses CRLF for scalar entries", () => {
    expect(formatEntry("value", "word", "\r\n")).toBe("value: word\r\n");
  });
});
