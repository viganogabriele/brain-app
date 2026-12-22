import type { PlacedNode } from "./graph-model.ts";

export function constellation(nodes: PlacedNode[]) {
  const buckets = new Map<string | null, PlacedNode[]>();

  for (const node of nodes) {
    const group = buckets.get(node.collection) ?? [];
    group.push(node);
    buckets.set(node.collection, group);
  }

  const groups = [...buckets.values()].toSorted((a, b) => b.length - a.length);

  return groups.flatMap((group, j) => {
    const angle = (j * 2 * Math.PI) / groups.length - 0.45;
    const orbit = groups.length === 1 ? 0 : 0.61;

    const spread = orbit
      ? Math.min(0.42, 1.3 / groups.length ** 0.6) *
        Math.pow(group.length / (groups[0]?.length ?? 1), 0.26)
      : 0.92;

    return group
      .toSorted((a, b) => b.linkCount - a.linkCount)
      .map((node, i) => {
        const r = spread * Math.sqrt(i / group.length),
          t = i * 2.39996 + angle;

        return {
          ...node,
          x: orbit * Math.cos(angle) + r * Math.cos(t),
          y: orbit * Math.sin(angle) + r * Math.sin(t),
          z: 0.4 * Math.sin(angle * 2 + 0.6) + spread * Math.cos(i * 1.72),
          sx: 0,
          sy: 0,
          depth: 0,
          size: 0,
        };
      });
  });
}

export type Star = ReturnType<typeof constellation>[number];

export function pick(stars: Star[], x: number, y: number, pad: number) {
  let best,
    distance = pad;

  for (const n of stars) {
    const d = Math.hypot(n.sx - x, n.sy - y);

    if (d <= n.size || d < distance) {
      best = n;
      distance = d <= n.size ? 0 : d;
    }
  }

  return best;
}
