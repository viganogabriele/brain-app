import { useEffect, useImperativeHandle, useRef, type Ref } from "react";

import { GraphScene } from "./graph-scene.ts";
import type { GraphViewHandle, GraphViewProps } from "./graph-view.ts";

/** Reads the theme's real colours: the collection tones and the accent are CSS variables. */
function readPalette(
  probeHost: HTMLElement,
  nodes: GraphViewProps["nodes"],
  colourOf: GraphViewProps["colourOf"],
) {
  const probe = document.createElement("span");
  probe.hidden = true;
  probeHost.append(probe);
  const palette = new Map<string, string>();

  for (const collection of new Set(nodes.map((node) => node.collection))) {
    probe.dataset.collectionColor = colourOf(collection);
    const tone = getComputedStyle(probe).getPropertyValue("--collection-tone").trim();
    palette.set(collection ?? "", tone || getComputedStyle(probeHost).color);
  }

  probe.remove();
  const accent = getComputedStyle(probeHost).getPropertyValue("--accent-color").trim();

  return { palette, accent };
}

export default function Graph3D({
  groups,
  nodes,
  edges,
  visible,
  colourOf,
  selected,
  focus,
  centre,
  onSelect,
  onOpen,
  onFail,
  ref,
}: GraphViewProps & {
  groups: { name: string | null; label: string; count: number }[];
  onFail: () => void;
  ref?: Ref<GraphViewHandle>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GraphScene | null>(null);
  const latest = useRef({ selected, onSelect, onOpen, onFail });

  latest.current = { selected, onSelect, onOpen, onFail };

  useEffect(() => {
    const element = host.current;

    if (!element) return undefined;

    let instance: GraphScene;

    try {
      instance = new GraphScene(element, {
        onNodeClick: (id) => {
          const current = latest.current;

          // A second click on the selected page opens it (a double-click lands here too).
          if (current.selected === id) current.onOpen(id);
          else {
            current.onSelect(id);
            instance.flyTo(id);
          }
        },
        onBackgroundClick: () => latest.current.onSelect(undefined),
        onFail: () => latest.current.onFail(),
      });
    } catch (error) {
      console.warn("The 3D graph could not start; showing the 2D view.", error);
      latest.current.onFail();

      return undefined;
    }

    scene.current = instance;

    const observer = new ResizeObserver(([entry]) => {
      if (entry) instance.resize(entry.contentRect.width, entry.contentRect.height);
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
      instance.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = scene.current;

    if (!instance || !host.current) return;
    const { palette, accent } = readPalette(host.current, nodes, colourOf);
    instance.setPalette(palette, accent);
    instance.setGraph(
      nodes,
      edges,
      new Map(groups.map((g) => [g.name, g.label + "  ·  " + g.count])),
    );
  }, [nodes, edges, colourOf, groups]);

  useEffect(() => {
    scene.current?.setVisible(visible);
  }, [visible]);

  useEffect(() => {
    scene.current?.setSelected(selected);
  }, [selected]);

  useEffect(() => {
    scene.current?.frameInitial(focus);
  }, [focus]);

  useEffect(() => {
    if (centre) scene.current?.flyTo(centre.id);
  }, [centre]);

  useImperativeHandle(
    ref,
    () => ({
      zoomBy: (factor) => scene.current?.zoomBy(factor),
      fit: () => scene.current?.fit(),
    }),
    [],
  );

  return (
    <div data-graph-3d>
      <div ref={host} data-graph-3d-host />
    </div>
  );
}
