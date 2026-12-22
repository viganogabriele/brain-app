import { surface } from "./cortex.ts";
import type { Pose } from "./graph-gl.ts";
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

        return {
          ...node,
          x: n.x,
          y: n.y,
          z: n.z + 0.03,
          // Where `project` last put it on screen.
          sx: 0,
          sy: 0,
          depth: 0,
          size: 0,
          facing: 1,
          alpha: 1,
          state: 0,
        };
      });
  });
}

export type Star = ReturnType<typeof constellation>[number];

interface Point {
  x: number;
  y: number;
  z: number;
}

/** The cortex is roughly an ellipsoid this deep: arcs cross it as if it were a sphere. */
const depth = 0.62;

/** The path of a link over the cortex, from `a` at 0 to `b` at 1. */
export function arc(a: Point, b: Point) {
  const la = Math.hypot(a.x, a.y, a.z / depth);
  const lb = Math.hypot(b.x, b.y, b.z / depth);
  const p = { x: a.x / la, y: a.y / la, z: a.z / depth / la };
  const q = { x: b.x / lb, y: b.y / lb, z: b.z / depth / lb };
  const dot = p.x * q.x + p.y * q.y + p.z * q.z;
  const angle = Math.acos(Math.max(-0.999, Math.min(0.999, dot)));

  return (t: number): Point => {
    const middle = Math.sin(Math.PI * t);
    const u = Math.sin((1 - t) * angle) / Math.sin(angle);
    const v = Math.sin(t * angle) / Math.sin(angle);
    // Bowed sideways too, so a link still reads as an arc when seen from straight above.
    const bow = 0.17 * middle;
    const x = p.x * u + q.x * v + (p.y * q.z - p.z * q.y) * bow;
    const y = p.y * u + q.y * v + (p.z * q.x - p.x * q.z) * bow;
    const z = p.z * u + q.z * v + (p.x * q.y - p.y * q.x) * bow;
    const reach = (la + (lb - la) * t + (0.03 + 0.08 * angle) * middle) / Math.hypot(x, y, z);

    return { x: x * reach, y: y * reach, z: z * reach * depth };
  };
}

/** The steepest pitch: the poles never quite face the viewer, so left and right keep their meaning. */
export const steepest = 1.35;

/**
 * The camera after a drag of `x`, `y` radians in screen directions: what faces the viewer follows the
 * pointer. Positive pitch lifts the front, so it runs against the screen's downward `y`.
 * The cortex turns about its own centre, which stays where it is on screen: turning about the camera's
 * target would swing the cortex out of view once the target is a page on its surface.
 */
export function turned(pose: Pose, x: number, y: number) {
  const yaw = pose.yaw + x;
  const pitch = Math.max(-steepest, Math.min(steepest, pose.pitch - y));
  const [cy, sy] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
  const [cp, sp] = [Math.cos(pose.pitch), Math.sin(pose.pitch)];
  const d = pose.z * cy - pose.x * sy;

  // The target as the viewer sees it from the centre: the same before and after the turn.
  const seen = {
    x: pose.x * cy + pose.z * sy,
    y: pose.y * cp - d * sp,
    z: pose.y * sp + d * cp,
  };

  const [ny, my] = [Math.cos(yaw), Math.sin(yaw)];
  const [np, mp] = [Math.cos(pitch), Math.sin(pitch)];
  const e = seen.z * np - seen.y * mp;

  return {
    yaw,
    pitch,
    x: seen.x * ny - e * my,
    y: seen.y * np + seen.z * mp,
    z: seen.x * my + e * ny,
  };
}

/** How far the view may be moved from the centre of the cortex, so the graph cannot get lost. */
const roam = 1.2;

/**
 * The camera's target after moving it `x`, `y` across the screen, in graph units at the target's
 * depth: the inverse of the rotation in `project`.
 */
export function shifted(pose: Pose, x: number, y: number) {
  const [cy, sy] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
  const [cp, sp] = [Math.cos(pose.pitch), Math.sin(pose.pitch)];

  const to = {
    x: pose.x + x * cy + y * sp * sy,
    y: pose.y + y * cp,
    z: pose.z + x * sy - y * sp * cy,
  };

  // A distance, not a box: turning keeps it, so moving after a turn never jumps back to the limit.
  const keep = Math.min(1, roam / Math.hypot(to.x, to.y, to.z));

  return { x: to.x * keep, y: to.y * keep, z: to.z * keep };
}

/** Screen position, size and orientation of every star for one camera, back to front. */
export function project(
  stars: Star[],
  camera: { pose: Pose; width: number; height: number; scale: number },
) {
  const { pose, width, height, scale } = camera;
  const [cy, sy] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
  const [cp, sp] = [Math.cos(pose.pitch), Math.sin(pose.pitch)];
  const grow = Math.sqrt(pose.zoom) * Math.min(1, Math.max(0.75, width / 480));

  for (const n of stars) {
    const x = n.x - pose.x;
    const y = n.y - pose.y;
    const z = n.z - pose.z;
    const d = z * cy - x * sy;
    n.depth = y * sp + d * cp;
    const perspective = 3.8 / (3.8 - n.depth);
    n.sx = width / 2 + (x * cy + z * sy) * scale * perspective;
    n.sy = height / 2 + (y * cp - d * sp) * scale * perspective;
    n.size = Math.max(3, (2.6 + Math.sqrt(n.linkCount) * 1.6) * perspective * grow);
    // The cortex is flatter front to back, so its normals lean towards the viewer.
    const nz = n.z / 0.38;
    n.facing = (n.y * sp + (nz * cy - n.x * sy) * cp) / Math.hypot(n.x, n.y, nz);
  }

  stars.sort((a, b) => a.depth - b.depth);
}

/** Below this a page has turned behind the cortex: a ghost that no longer takes the pointer. */
export const horizon = -0.15;

/** The page under the pointer, else the closest within `pad`; the front one wins an overlap. */
export function pick(stars: Star[], x: number, y: number, pad: number) {
  let best: Star | undefined;
  let distance = pad;

  for (const n of stars) {
    if (n.facing < horizon) continue;
    const d = Math.hypot(n.sx - x, n.sy - y);

    if (d <= n.size || d < distance) {
      best = n;
      distance = d <= n.size ? 0 : d;
    }
  }

  return best;
}
