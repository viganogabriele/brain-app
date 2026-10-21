import type { Graph, GraphNode, Collection, PaletteColor } from "@brain/shared";
import { PALETTE } from "@brain/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import ForceGraph, { type ForceGraphMethods, type NodeObject } from "react-force-graph-2d";

import { neighbours } from "./graph-model.ts";

export default function GraphCanvas({
  graph,
  collections,
  selected,
  onSelect,
  onOpen,
}: {
  graph: Graph;
  collections: Collection[];
  selected?: string;
  onSelect: (path: string) => void;
  onOpen: (path: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<ForceGraphMethods<GraphNode> | undefined>(undefined);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const [colors] = useState(() => {
    const css = getComputedStyle(document.documentElement);
    const palette = new Map<PaletteColor, string>();

    for (const name of [...PALETTE, "white"] as const)
      palette.set(name, css.getPropertyValue(`--collection-${name}`).trim());

    return {
      palette,
      edge: css.getPropertyValue("--muted-foreground").trim(),
      text: css.getPropertyValue("--foreground").trim(),
      highlight: css.getPropertyValue("--primary").trim(),
    };
  });

  const data = useMemo(
    () => ({
      nodes: graph.nodes.map((node) => ({ ...node })),
      links: graph.edges.map((edge) => ({ ...edge })),
    }),
    [graph],
  );

  const adjacent = useMemo(
    () => (selected ? neighbours(graph, selected) : new Set<string>()),
    [graph, selected],
  );

  const lastClick = useRef({ path: "", time: 0 });
  const pendingFocus = useRef(true);

  useEffect(() => {
    const element = container.current;

    if (!element) return undefined;

    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );

    observer.observe(element);
    setSize({ width: element.clientWidth, height: element.clientHeight });

    return () => observer.disconnect();
  }, []);

  function center() {
    const node: NodeObject<GraphNode> | undefined = data.nodes.find(
      (entry) => entry.id === selected,
    );

    if (node?.x !== undefined && node.y !== undefined) {
      instance.current?.centerAt(node.x, node.y, 400);
      instance.current?.zoom(2, 400);
      pendingFocus.current = false;
    }
  }

  useEffect(() => {
    pendingFocus.current = true;

    const node: NodeObject<GraphNode> | undefined = data.nodes.find(
      (entry) => entry.id === selected,
    );

    if (node?.x !== undefined && node.y !== undefined) {
      instance.current?.centerAt(node.x, node.y, 400);
      instance.current?.zoom(2, 400);
      pendingFocus.current = false;
    }
  }, [selected, data]);

  return (
    <div ref={container} className="h-full min-h-96 w-full" aria-label="Interactive graph">
      {size.width > 0 && (
        <ForceGraph<GraphNode>
          ref={instance}
          width={size.width}
          height={size.height}
          graphData={data}
          cooldownTicks={100}
          enableNodeDrag={false}
          nodeRelSize={4}
          linkWidth={0.8}
          nodeLabel={(node) =>
            node.title.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
          }
          nodeVal={() => 2}
          nodeColor={(node) =>
            colors.palette.get(
              collections.find((entry) => entry.name === node.collection)?.color ?? "white",
            ) ?? ""
          }
          nodeCanvasObjectMode={() => "after"}
          nodeCanvasObject={(node, context, scale) => {
            const label = node.title.length > 28 ? `${node.title.slice(0, 27)}…` : node.title;
            context.font = `${11 / scale}px Inter, sans-serif`;
            context.textAlign = "center";
            context.fillStyle = colors.text;
            context.fillText(label, node.x ?? 0, (node.y ?? 0) + 7 + 14 / scale);

            if (node.id !== selected && !adjacent.has(node.id)) return;
            context.beginPath();
            context.arc(node.x ?? 0, node.y ?? 0, 8, 0, 2 * Math.PI);
            context.strokeStyle = colors.highlight;
            context.lineWidth = node.id === selected ? 2 : 1;
            context.stroke();
          }}
          linkColor={() => colors.edge}
          onNodeClick={(node) => {
            const now = Date.now();

            if (lastClick.current.path === node.id && now - lastClick.current.time < 350)
              onOpen(node.id);
            else onSelect(node.id);
            lastClick.current = { path: node.id, time: now };
          }}
          onEngineTick={() => {
            if (pendingFocus.current && selected) center();
          }}
          onEngineStop={() => {
            if (selected) center();
            else if (pendingFocus.current) {
              instance.current?.zoomToFit(400, 40);
              pendingFocus.current = false;
            }
          }}
        />
      )}
    </div>
  );
}
