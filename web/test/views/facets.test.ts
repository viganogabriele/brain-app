import { CollectionSchema } from "@brain/shared";
import { expect, it } from "vite-plus/test";

import {
  chosenValues,
  describe,
  facetOptions,
  facetsOf,
  withChoice,
} from "../../src/components/collection/facets.ts";
import {
  defaultLayout,
  inScope,
  sortOptions,
  supportedViews,
  visibleItems,
} from "../../src/components/collection/model.ts";
import { conditionsFor } from "../../src/components/cockpit/widgets/types.ts";
import { valueLabel } from "../../src/components/collection/presentation.ts";
import { collection, field, item } from "./fixtures.tsx";

const contacts = CollectionSchema.parse({
  ...collection,
  titleField: "name",
  summary: ["role"],
  fields: [
    field("name", "text"),
    field("role", "text"),
    field("city", "text"),
    field("level", "enum", { values: ["never-met", "close", "unused"] }),
    field("keen", "boolean"),
    field("tags", "list"),
    field("seen", "date", { staleAfterDays: 90 }),
  ],
});

const people = [
  item("Ada", { role: "Chef", city: "Rome", level: "close", tags: ["a", "b"], seen: "2026-01-01" }),
  item("Bea", { role: "Poet", city: "Rome", level: "never-met", tags: ["a"], seen: "2026-10-01" }),
  item("Cam", { role: "Pilot", city: "Rome", level: "never-met", keen: true }),
  item("Dan", { city: "Oslo", level: "close" }),
];

it("offers only fields whose values gather items, states first, with counts", () => {
  const facets = facetsOf(contacts, people);

  // Every role is different: that is for search, not for a filter.
  expect(facets.map((facet) => facet.field.name)).toEqual(["level", "keen", "city", "tags"]);
  expect(facets[0]?.options).toEqual([
    { value: "never-met", label: "Never met", count: 2 },
    { value: "close", label: "Close", count: 2 },
    { value: "unused", label: "Unused", count: 0 },
  ]);
  expect(facets[3]?.options.at(-1)).toEqual({ value: "", label: "None", count: 2 });
});

it("reads and writes choices whatever way a condition was written", () => {
  const options = facetsOf(contacts, people)[0]?.options ?? [];
  const not = { field: "level", op: "not" as const, values: ["never-met"] };

  // An exclusion is said in words: ticking the other values would keep different items of a list.
  expect(chosenValues([not], options)).toEqual([]);
  expect(describe([not], options)).toBe("not Never met");
  expect(describe([not, { field: "level", op: "is", values: ["CLOSE"] }], options)).toBe(
    "not Never met and Close",
  );
  expect(chosenValues([{ field: "level", op: "is", values: ["CLOSE"] }], options)).toEqual([
    "close",
  ]);
  expect(chosenValues([{ field: "level", op: "empty", values: [] }], options)).toEqual([""]);
  expect(withChoice([not], "level", [])).toEqual([]);
  expect(withChoice([not], "city", ["Rome", ""])).toEqual([
    not,
    { field: "city", op: "any", values: ["Rome", ""] },
  ]);
});

const select = (values: string[]) =>
  visibleItems(
    people,
    contacts,
    { conditions: [{ field: "tags", op: "any", values }] },
    "",
    "title",
  ).map((entry) => entry.title);

it("treats a missing value as a choice of its own", () => {
  expect(select([""])).toEqual(["Cam", "Dan"]);
  expect(select(["b", ""])).toEqual(["Ada", "Cam", "Dan"]);
});

const titles = (scope: "overdue" | "incomplete") =>
  people.flatMap((entry) => (inScope(entry, contacts, scope, "2026-10-20") ? [entry.title] : []));

it("finds what is overdue and what lacks details", () => {
  expect(titles("overdue")).toContain("Ada");
  expect(titles("overdue")).not.toContain("Bea");
  expect(titles("incomplete")).toEqual(["Dan"]);
});

it("opens dated collections as a timeline and every other one as its schema says", () => {
  const events = CollectionSchema.parse({
    ...collection,
    views: [
      { type: "table", sort: null },
      { type: "calendar", field: "when" },
    ],
  });

  expect(defaultLayout(events)).toBe("cards");
  expect(defaultLayout(contacts)).toBe("table");
  expect(
    defaultLayout({ ...events, views: [{ type: "board", groupBy: "phase" }, ...events.views] }),
  ).toBe("board");
});

it("puts coded values in words and leaves written text alone", () => {
  expect(valueLabel("never-met")).toBe("Never met");
  expect(valueLabel("iPhone app")).toBe("iPhone app");
  expect(valueLabel("KDE")).toBe("KDE");
});

it("counts spellings that differ only in case as the one choice they are", () => {
  const rows = [item("A", { city: "Rome" }), item("B", { city: "rome" }), item("C", {})];

  expect(facetOptions(field("city", "text"), rows)).toEqual([
    { value: "Rome", label: "Rome", count: 2 },
    { value: "", label: "None", count: 1 },
  ]);
});

it("names a view that filters, so its filter is a choice and never hidden behind All", () => {
  const filter = [{ field: "level", op: "is" as const, values: ["close"] }];
  const views = supportedViews({ ...contacts, views: [{ type: "table", sort: null, filter }] }, []);

  expect(views[0]).toMatchObject({ label: "Close", filter });
  expect(views).toContainEqual({ type: "table", sort: null });
});

it("names the order in force even when it is not one of those offered", () => {
  expect(sortOptions(contacts, "-city").at(-1)).toEqual({ value: "-city", label: "City: Z to A" });
  expect(sortOptions(contacts, "seen")).toEqual(sortOptions(contacts));
});

it("reads a widget's where as the same conditions its Open link carries", () => {
  expect(conditionsFor({ level: "close", city: ["Rome", "Oslo"], role: null })).toEqual([
    { field: "level", op: "is", values: ["close"] },
    { field: "city", op: "any", values: ["Rome", "Oslo"] },
    { field: "role", op: "empty", values: [] },
  ]);
});
