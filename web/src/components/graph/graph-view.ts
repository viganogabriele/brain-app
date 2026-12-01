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

let webgl: boolean | undefined;

/** True when the browser can create a WebGL context (jsdom and locked-down browsers cannot). */
export function webglAvailable(): boolean {
  if (webgl !== undefined) return webgl;

  if (typeof window === "undefined" || typeof window.WebGLRenderingContext === "undefined") {
    webgl = false;

    return webgl;
  }

  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");

    webgl = Boolean(context);
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webgl = false;
  }

  return webgl;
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
