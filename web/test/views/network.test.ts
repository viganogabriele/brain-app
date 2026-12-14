import { expect, it } from "vite-plus/test";
import { collectionSearchSchema, visibleItems } from "../../src/components/collection/model.ts";
import { collection, items, item } from "./fixtures.tsx";

it("respects schema order in either direction and leaves unknown and empty values last", () => {
  expect(visibleItems(items, collection, {}, "", "phase").map((row) => row.title)).toEqual([
    "Beta",
    "Alpha",
    "Gamma",
    "Delta",
  ]);
  expect(visibleItems(items, collection, {}, "", "-phase").map((row) => row.title)).toEqual([
    "Alpha",
    "Beta",
    "Gamma",
    "Delta",
  ]);
});

it("combines boolean, negative, list membership, empty and multi-choice conditions", () => {
  const rows = [
    item("Ada", { tags: ["a", "student-org"], want: true, level: "never-met" }),
    item("Bea", { level: "friendly", want: false }),
    item("Cam", { level: "know", want: true }),
  ];

  const select = (...conditions: unknown[]) =>
    visibleItems(rows, collection, collectionSearchSchema.parse({ conditions }), "", "title").map(
      (row) => row.title,
    );

  expect(select({ field: "level", op: "not", values: ["never-met"] })).toEqual(["Bea", "Cam"]);
  expect(
    select(
      { field: "level", op: "any", values: ["friendly", "know"] },
      { field: "want", op: "is", values: ["true"] },
    ),
  ).toEqual(["Cam"]);
  expect(select({ field: "tags", op: "contains", values: ["student-org"] })).toEqual(["Ada"]);
  expect(select({ field: "tags", op: "empty" })).toEqual(["Bea", "Cam"]);
});
