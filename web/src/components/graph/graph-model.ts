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

export function isPerson(node: GraphNode, contactCollections: ReadonlySet<string>): boolean {
  return node.collection !== null && contactCollections.has(node.collection);
}

/** A shared file is context, not evidence of a personal relationship. */
export function personConnections(
  graph: Graph,
  path: string,
  contactCollections: ReadonlySet<string>,
) {
  const adjacency = new Map<string, Set<string>>();

  for (const edge of graph.edges) {
    for (const [from, to] of [
      [edge.source, edge.target],
      [edge.target, edge.source],
    ]) {
      if (!from || !to) continue;
      const set = adjacency.get(from) ?? new Set<string>();
      set.add(to);
      adjacency.set(from, set);
    }
  }

  const adjacent = adjacency.get(path) ?? new Set<string>();
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const result: { person: GraphNode; direct: boolean; contexts: GraphNode[] }[] = [];

  for (const person of graph.nodes) {
    if (person.id === path || !isPerson(person, contactCollections)) continue;
    const contexts: GraphNode[] = [];

    for (const id of adjacency.get(person.id) ?? []) {
      const context = byId.get(id);

      if (adjacent.has(id) && context && !isPerson(context, contactCollections))
        contexts.push(context);
    }

    const direct = adjacent.has(person.id);

    if (direct || contexts.length) result.push({ person, direct, contexts });
  }

  return result.toSorted(
    (a, b) =>
      Number(b.direct) - Number(a.direct) ||
      b.contexts.length - a.contexts.length ||
      a.person.title.localeCompare(b.person.title),
  );
}
