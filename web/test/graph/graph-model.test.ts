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

it("lays out every node once with unique undirected edges and finite bounds", async () => {
  const { layoutGraph, nodeRadius } = await import("../../src/components/graph/graph-model.ts");
  const layout = layoutGraph(graph);

  expect(layout.nodes.map((node) => node.id)).toEqual(graph.nodes.map((node) => node.id));
  expect(layout.edges).toEqual([
    { source: "books/alpha.md", target: "recipes/beta.md" },
    { source: "gamma.md", target: "books/alpha.md" },
  ]);
  expect(layout.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(
    true,
  );
  expect(layout.nodes[0]?.radius).toBe(nodeRadius(3));
  expect(nodeRadius(10_000)).toBe(22);
  expect(layout.bounds.width).toBeGreaterThan(0);
  expect(layoutGraph(graph).nodes.map((node) => [node.x, node.y])).toEqual(
    layout.nodes.map((node) => [node.x, node.y]),
  );
});
