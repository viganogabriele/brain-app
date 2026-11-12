import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from "d3-force";
import type { Graph, GraphNode } from "@brain/shared";

export function filterGraph(
  graph: Graph,
  hiddenCollections: ReadonlySet<string | null>,
  hiddenTags: ReadonlySet<string>,
): Graph {
  const nodes = graph.nodes.filter(
    (node) =>
      !hiddenCollections.has(node.collection) && !node.tags.some((tag) => hiddenTags.has(tag)),
  );

  const ids = new Set(nodes.map((node) => node.id));

  return {
    nodes,
    edges: graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
  };
}

export function neighbours(graph: Graph, path: string): Set<string> {
  const ids = new Set(graph.nodes.map((node) => node.id));
  const result = new Set<string>();

  for (const edge of graph.edges) {
    if (edge.source === path && edge.target !== path && ids.has(edge.target))
      result.add(edge.target);

    if (edge.target === path && edge.source !== path && ids.has(edge.source))
      result.add(edge.source);
  }

  return result;
}

export function linkCountsByCollection(graph: Graph, path: string): Map<string | null, number> {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const counts = new Map<string | null, number>();

  for (const edge of graph.edges) {
    const other =
      edge.source === path ? edge.target : edge.target === path ? edge.source : undefined;

    const node = other === undefined ? undefined : nodes.get(other);

    if (node) counts.set(node.collection, (counts.get(node.collection) ?? 0) + 1);
  }

  return counts;
}

export function findFocus(graph: Graph, path?: string): GraphNode | undefined {
  return graph.nodes.find((node) => node.id === path);
}

export interface PlacedNode extends GraphNode {
  x: number;
  y: number;
  radius: number;
}

type SimulationNode = GraphNode & SimulationNodeDatum & { radius: number };

export interface GraphLayout {
  nodes: PlacedNode[];
  edges: { source: string; target: string }[];
  bounds: { x: number; y: number; width: number; height: number };
}

export function nodeRadius(linkCount: number): number {
  return Math.min(22, 5 + Math.sqrt(linkCount) * 3);
}

/** Undirected, de-duplicated edges between nodes that exist. */
export function uniqueEdges(graph: Graph): { source: string; target: string }[] {
  const ids = new Set(graph.nodes.map((node) => node.id));
  const seen = new Set<string>();
  const result: { source: string; target: string }[] = [];

  for (const edge of graph.edges) {
    if (edge.source === edge.target || !ids.has(edge.source) || !ids.has(edge.target)) continue;
    const key = [edge.source, edge.target].toSorted().join("\0");

    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ source: edge.source, target: edge.target });
  }

  return result;
}

/** A settled force-directed layout. Deterministic for the same graph. */
export function layoutGraph(graph: Graph): GraphLayout {
  const edges = uniqueEdges(graph);

  const nodes: SimulationNode[] = graph.nodes.map((node) => ({
    ...node,
    radius: nodeRadius(node.linkCount),
  }));

  const links = edges.map((edge) => ({ ...edge }));

  const simulation = forceSimulation(nodes)
    .force(
      "link",
      forceLink<SimulationNode, { source: string; target: string }>(links)
        .id((node) => node.id)
        .distance(70)
        .strength(0.35),
    )
    .force("charge", forceManyBody().strength(-160).distanceMax(600))
    .force(
      "collide",
      forceCollide<SimulationNode>((node) => node.radius + 6),
    )
    .force("x", forceX(0).strength(0.06))
    .force("y", forceY(0).strength(0.06))
    .stop();

  simulation.tick(300);

  const placed = nodes.map((node) => ({
    id: node.id,
    slug: node.slug,
    title: node.title,
    collection: node.collection,
    linkCount: node.linkCount,
    tags: node.tags,
    radius: node.radius,
    x: node.x ?? 0,
    y: node.y ?? 0,
  }));

  const pad = 48;
  const xs = placed.map((node) => node.x);
  const ys = placed.map((node) => node.y);
  const minX = Math.min(0, ...xs) - pad;
  const minY = Math.min(0, ...ys) - pad;
  const maxX = Math.max(0, ...xs) + pad;
  const maxY = Math.max(0, ...ys) + pad;

  return {
    nodes: placed,
    edges,
    bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
  };
}
