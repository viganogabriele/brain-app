import { surface } from "./cortex.ts";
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
    const side = j % 2 ? 1 : -1;
    const rows = Math.ceil((groups.length - (j % 2)) / 2);
    const band = Math.floor(j / 2);
    const center = 1.82 * ((band + 0.5) / rows - 0.5);

    return group
      .toSorted((a, b) => b.linkCount - a.linkCount)
      .map((node, i) => {
        const r = Math.sqrt(i / group.length);
        const t = i * 2.39996;
        const latitude = Math.asin(center + (r * Math.sin(t) * 0.87) / rows);
        const longitude = Math.asin(r * Math.cos(t) * 0.94);

        const n = surface(
          side,
          Math.cos(latitude) * Math.sin(longitude),
          Math.sin(latitude),
          Math.cos(latitude) * Math.cos(longitude),
        );

        return { ...node, x: n.x, y: n.y, z: n.z + 0.03, sx: 0, sy: 0, depth: 0, size: 0 };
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
