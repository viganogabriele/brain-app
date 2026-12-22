import {
  arc,
  constellation,
  pick,
  project,
  shifted,
  turned,
} from "../../src/components/graph/constellation.ts";
import { cortexMesh, stride } from "../../src/components/graph/cortex.ts";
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

it("projects the page the camera looks at to the centre and leaves pages behind the cortex unpickable", () => {
  const stars = constellation(layoutGraph(graph, "3d").nodes);
  const [target] = stars;

  if (!target) throw new Error("No stars");
  const { x, y, z } = target;
  const view = { width: 800, height: 600, scale: 250 };
  const yaw = Math.atan2(-x, z);
  const pitch = Math.atan2(y, Math.hypot(x, z));

  project(stars, { ...view, pose: { x, y, z, yaw, pitch, zoom: 1.5 } });
  expect(target.sx).toBeCloseTo(400);
  expect(target.sy).toBeCloseTo(300);
  expect(target.facing).toBeGreaterThan(0.5);
  expect(pick(stars, 400, 300, 0)).toBe(target);
  expect(stars.map((n) => n.depth)).toEqual(stars.map((n) => n.depth).toSorted((a, b) => a - b));

  project(stars, { ...view, pose: { x, y, z, yaw: yaw + Math.PI, pitch: -pitch, zoom: 1.5 } });
  expect(target.facing).toBeLessThan(0);
  expect(pick([target], target.sx, target.sy, 10)).toBeUndefined();
});

it("arcs a link from page to page above the straight line between them", () => {
  const [a, b] = constellation(layoutGraph(graph, "3d").nodes);

  if (!a || !b) throw new Error("No stars");
  const path = arc(a, b);

  for (const [point, end] of [
    [path(0), a],
    [path(1), b],
  ] as const) {
    expect(point.x).toBeCloseTo(end.x);
    expect(point.y).toBeCloseTo(end.y);
    expect(point.z).toBeCloseTo(end.z);
  }

  const { x, y, z } = path(0.5);
  expect(Math.hypot(x, y, z)).toBeGreaterThan(
    Math.hypot((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2),
  );
  expect(Object.values(arc(a, a)(0.5)).every(Number.isFinite)).toBe(true);
});

it("builds a finite cortex mesh with unit normals whose indices fit in 16 bits", () => {
  const mesh = cortexMesh();
  const vertices = mesh.points.length / stride;
  expect(vertices).toBeLessThanOrEqual(65_536);
  expect(mesh.indices.length).toBe(mesh.full + mesh.coarse);
  expect(mesh.indices.reduce((max, index) => Math.max(max, index), 0)).toBeLessThan(vertices);
  expect(mesh.points.every(Number.isFinite)).toBe(true);

  for (let i = 0; i < mesh.points.length; i += stride * 997) {
    const [nx = 0, ny = 0, nz = 0] = mesh.points.slice(i + 4, i + 7);
    const length = Math.hypot(nx, ny, nz);
    // The poles collapse to a point and have no direction of their own.
    expect(length < 1e-6 || Math.abs(length - 1) < 1e-4).toBe(true);
  }
});

it("turns what faces the viewer the same way the pointer moves", () => {
  const [page] = constellation(layoutGraph(graph, "3d").nodes);

  if (!page) throw new Error("No stars");
  const home = { yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0, z: 0 };

  const drag = (x: number, y: number) => {
    const star = { ...page, x: 0, y: 0, z: 1 };
    project([star], {
      pose: { ...home, ...turned(home, x, y) },
      width: 800,
      height: 600,
      scale: 100,
    });

    return star;
  };

  expect(drag(0.2, 0).sx).toBeGreaterThan(400);
  expect(drag(0, 0.2).sy).toBeGreaterThan(300);
});

it("moves the camera across the screen, so what was under the pointer can be kept there", () => {
  const [page] = constellation(layoutGraph(graph, "3d").nodes);

  if (!page) throw new Error("No stars");
  const pose = { yaw: 0.7, pitch: -0.4, zoom: 1, x: 0, y: 0, z: 0 };
  const star = { ...page, x: 0, y: 0, z: 0 };
  project([star], {
    pose: { ...pose, ...shifted(pose, 0.2, -0.1) },
    width: 800,
    height: 600,
    scale: 100,
  });
  // A camera moved right and up sees the target's old place left and below the middle.
  expect(star.sx).toBeCloseTo(400 - 20);
  expect(star.sy).toBeCloseTo(300 + 10);
});

it("turns the cortex about its own centre, even when the camera looks at a page on its surface", () => {
  const [page] = constellation(layoutGraph(graph, "3d").nodes);

  if (!page) throw new Error("No stars");

  const centre = (pose: Parameters<typeof turned>[0]) => {
    const star = { ...page, x: 0, y: 0, z: 0 };
    project([star], { pose, width: 800, height: 600, scale: 100 });

    return star;
  };

  const from = { yaw: 0.7, pitch: -0.4, zoom: 1.5, x: 0.6, y: 0.5, z: 0.2 };
  const before = centre(from);

  // Sideways, all the way round, and against the steepest pitch.
  for (const [x, y] of [
    [1.2, 0.3],
    [Math.PI, 0],
    [0.4, 9],
  ] as const) {
    const to = { ...from, ...turned(from, x, y) };
    const after = centre(to);
    expect(after.sx).toBeCloseTo(before.sx);
    expect(after.sy).toBeCloseTo(before.sy);
    expect(after.depth).toBeCloseTo(before.depth);
  }

  // Moving after a turn at the limit of the view does not jump.
  const edge = { ...from, ...shifted(from, 9, 9) };
  const turnedEdge = { ...edge, ...turned(edge, 0.8, 0.2) };
  const still = shifted(turnedEdge, 0, 0);
  expect(still.x).toBeCloseTo(turnedEdge.x);
  expect(still.y).toBeCloseTo(turnedEdge.y);
  expect(still.z).toBeCloseTo(turnedEdge.z);
});
