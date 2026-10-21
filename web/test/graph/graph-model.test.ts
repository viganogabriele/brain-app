import { GraphSchema } from "@brain/shared";
import { describe, expect, it } from "vite-plus/test";

import {
  filterGraph,
  findFocus,
  linkCountsByCollection,
  neighbours,
} from "../../src/components/graph/graph-model.ts";

const graph = GraphSchema.parse({
  nodes: [
    {
      id: "books/alpha.md",
      slug: "alpha",
      title: "Alpha",
      collection: "books",
      tags: ["quiet"],
      linkCount: 3,
    },
    {
      id: "recipes/beta.md",
      slug: "beta",
      title: "Beta",
      collection: "recipes",
      tags: ["quiet", "short"],
      linkCount: 2,
    },
    { id: "gamma.md", slug: "gamma", title: "Gamma", collection: null, tags: [], linkCount: 1 },
    { id: "delta.md", slug: "delta", title: "Delta", collection: null, tags: [], linkCount: 0 },
  ],
  edges: [
    { source: "books/alpha.md", target: "recipes/beta.md" },
    { source: "recipes/beta.md", target: "books/alpha.md" },
    { source: "gamma.md", target: "books/alpha.md" },
  ],
});

describe("graph model", () => {
  it("hides collections and removes dangling edges", () => {
    const filtered = filterGraph(graph, new Set(["recipes"]), new Set());
    expect(filtered.nodes.map((node) => node.id)).toEqual([
      "books/alpha.md",
      "gamma.md",
      "delta.md",
    ]);
    expect(filtered.edges).toEqual([{ source: "gamma.md", target: "books/alpha.md" }]);
    expect(filterGraph(graph, new Set([null]), new Set()).nodes).toHaveLength(2);
  });
  it("hides tags and combines both filters", () => {
    expect(filterGraph(graph, new Set(), new Set(["quiet"])).edges).toEqual([]);
    expect(
      filterGraph(graph, new Set([null]), new Set(["short"])).nodes.map((node) => node.id),
    ).toEqual(["books/alpha.md"]);
    expect(graph.nodes).toHaveLength(4);
  });
  it("finds neighbours in either direction without duplicates", () => {
    expect(neighbours(graph, "books/alpha.md")).toEqual(new Set(["recipes/beta.md", "gamma.md"]));
    expect(neighbours(graph, "delta.md")).toEqual(new Set());
    expect(neighbours(graph, "missing.md")).toEqual(new Set());
  });
  it("counts incident edges by the other node's collection", () => {
    expect(linkCountsByCollection(graph, "books/alpha.md")).toEqual(
      new Map([
        ["recipes", 2],
        [null, 1],
      ]),
    );
    expect(linkCountsByCollection(graph, "delta.md").size).toBe(0);
  });
  it("looks up focus by full path", () => {
    expect(findFocus(graph, "books/alpha.md")?.title).toBe("Alpha");
    expect(findFocus(graph, "alpha")).toBeUndefined();
    expect(findFocus(graph)).toBeUndefined();
  });
});

const person = (id: string) => ({
  id,
  slug: id,
  title: id,
  collection: "people",
  tags: [],
  linkCount: 1,
});

it("distinguishes direct profile references from shared contexts without inventing relationships", async () => {
  const { personConnections } = await import("../../src/components/graph/graph-model.ts");

  const network = GraphSchema.parse({
    nodes: [
      person("ada"),
      person("bea"),
      person("cy"),
      person("dee"),
      { ...person("meetup"), collection: "events" },
    ],
    edges: [
      { source: "ada", target: "bea" },
      { source: "bea", target: "ada" },
      { source: "meetup", target: "ada" },
      { source: "cy", target: "meetup" },
      { source: "meetup", target: "cy" },
    ],
  });

  const connections = personConnections(network, "ada", new Set(["people"]));
  expect(
    connections.map((connection) => [
      connection.person.id,
      connection.direct,
      connection.contexts.map((context) => context.id),
    ]),
  ).toEqual([
    ["bea", true, []],
    ["cy", false, ["meetup"]],
  ]);
  expect(personConnections(network, "dee", new Set(["people"]))).toEqual([]);
  expect(network.edges).toHaveLength(5);
});
