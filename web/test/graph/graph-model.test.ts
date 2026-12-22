import { constellation, pick } from "../../src/components/graph/constellation.ts";
import { GraphSchema } from "@brain/shared";
import { describe, expect, it } from "vite-plus/test";

import {
  layoutGraph,
  linkCountsByCollection,
  neighbours,
  nodeRadius,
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
  it("finds neighbours in either direction without duplicates", () => {
    expect(neighbours(graph, "books/alpha.md")).toEqual(new Set(["recipes/beta.md", "gamma.md"]));
    expect(neighbours(graph, "delta.md")).toEqual(new Set());
    expect(neighbours(graph, "missing.md")).toEqual(new Set());
  });
  it("counts distinct neighbours by collection, ignoring duplicate and reversed edges", () => {
    expect(linkCountsByCollection(graph, "books/alpha.md")).toEqual(
      new Map([
        ["recipes", 1],
        [null, 1],
      ]),
    );
    expect(linkCountsByCollection(graph, "delta.md").size).toBe(0);
  });
});

it("lays out every node once with unique undirected edges and finite bounds", () => {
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

it("gives an empty graph finite bounds", () => {
  const { bounds } = layoutGraph({ nodes: [], edges: [] });

  expect(Object.values(bounds).every(Number.isFinite)).toBe(true);
  expect(bounds.width).toBeGreaterThan(0);
});

it("keeps every page in space and picks the front surface when projections overlap", () => {
  const nodes = layoutGraph(graph, "3d").nodes;
  const stars = constellation(nodes);
  expect(new Set(stars.map((n) => n.id))).toEqual(new Set(graph.nodes.map((n) => n.id)));
  expect(constellation(nodes)).toEqual(stars);
  expect(pick(stars, 0, 0, 10)).toBe(stars.at(-1));
  expect(pick(stars, 100, 0, 10)).toBeUndefined();
});

it("places a thousand isolated pages on distinct finite surface points across an odd number of collections", () => {
  const nodes = Array.from({ length: 1000 }, (_, i) => ({
    id: String(i),
    title: String(i),
    slug: String(i),
    collection: i % 9 === 0 ? null : String(i % 9),
    tags: [],
    linkCount: 0,
  }));

  const stars = constellation(layoutGraph({ nodes, edges: [] }, "3d").nodes);

  expect(stars.every(({ x, y, z }) => Number.isFinite(x + y + z))).toBe(true);
  expect(new Set(stars.map(({ x, y, z }) => JSON.stringify([x, y, z]))).size).toBe(1000);
});
