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
