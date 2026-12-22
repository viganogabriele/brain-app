import type { PlacedNode } from "./graph-model.ts";

/** What the page hands either renderer. Both draw `nodes`, but only the ids in `visible`. */
export interface GraphViewProps {
  nodes: PlacedNode[];
  edges: { source: string; target: string }[];
  visible: ReadonlySet<string>;
  /** Collection name → colour name (teal, blue, …). */
  colourOf: (collection: string | null) => string;
  selected?: string;
  /** The URL's `focus`: centre on it when the view first appears. */
  focus?: string;
  /** Changes whenever the page asks to bring a node into view (search, side card). */
  centre?: { id: string; nonce: number };
  onSelect: (id: string | undefined) => void;
  onOpen: (id: string) => void;
}

export interface GraphViewHandle {
  zoomBy: (factor: number) => void;
  fit: () => void;
}

export type GraphMode = "2d" | "3d";

export function reducedMotion() {
  return (
    document.documentElement.dataset.motion === "none" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

type Graphics = "none" | "software" | "gpu";

let graphics: Graphics | undefined;

function detect(): Graphics {
  if (typeof window === "undefined" || typeof window.WebGL2RenderingContext === "undefined")
    return "none";

  try {
    const gl = document.createElement("canvas").getContext("webgl2");

    if (!gl) return "none";
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();

    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer)
      ? "software"
      : "gpu";
  } catch {
    return "none";
  }
}

/** True when the browser can create a WebGL 2 context (jsdom and locked-down browsers cannot). */
export function webglAvailable(): boolean {
  graphics ??= detect();

  return graphics !== "none";
}

/** False when the browser emulates the GPU on the CPU, where every pixel is expensive. */
export function gpuAvailable(): boolean {
  graphics ??= detect();

  return graphics === "gpu";
}

/** Undirected neighbour lists for the given edges. */
export function adjacency(edges: { source: string; target: string }[]) {
  const result = new Map<string, Set<string>>();

  for (const { source, target } of edges) {
    if (!result.has(source)) result.set(source, new Set());

    if (!result.has(target)) result.set(target, new Set());

    result.get(source)?.add(target);
    result.get(target)?.add(source);
  }

  return result;
}
