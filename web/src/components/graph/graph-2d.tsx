import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  type WheelEvent as ReactWheelEvent,
} from "react";

import type { GraphLayout, PlacedNode } from "./graph-model.ts";
import { holdSpace } from "./hold-space.ts";
import {
  adjacency,
  reducedMotion,
  type GraphViewHandle,
  type GraphViewProps,
} from "./graph-view.ts";

interface View {
  x: number;
  y: number;
  k: number;
}

const minZoom = 0.15;
const maxZoom = 4;
const labelZoom = 1.3;

function clampZoom(k: number) {
  return Math.min(maxZoom, Math.max(minZoom, k));
}

function bounds(nodes: PlacedNode[]): GraphLayout["bounds"] {
  const pad = 48;
  const xs = nodes.map((node) => node.x);
  const ys = nodes.map((node) => node.y);
  const minX = Math.min(0, ...xs) - pad;
  const minY = Math.min(0, ...ys) - pad;

  return {
    x: minX,
    y: minY,
    width: Math.max(0, ...xs) + pad - minX,
    height: Math.max(0, ...ys) + pad - minY,
  };
}

function fit(box: GraphLayout["bounds"], width: number, height: number): View {
  const k = clampZoom(Math.min(width / box.width, height / box.height, 1.6));

  return {
    k,
    x: width / 2 - (box.x + box.width / 2) * k,
    y: height / 2 - (box.y + box.height / 2) * k,
  };
}

function centreOn(node: PlacedNode, width: number, height: number, k: number): View {
  return { k, x: width / 2 - node.x * k, y: height / 2 - node.y * k };
}

/** Wheel delta in pixels, whatever unit the device reports (lines on most mouse wheels in Firefox). */
function wheelPixels(event: { deltaY: number; deltaMode: number }, pageHeight: number) {
  if (event.deltaMode === 1) return event.deltaY * 16;

  if (event.deltaMode === 2) return event.deltaY * pageHeight;

  return event.deltaY;
}

function nodeIdAt(target: EventTarget) {
  return target instanceof Element
    ? target.closest("[data-node-id]")?.getAttribute("data-node-id")
    : null;
}

/**
 * The SVG graph: used where WebGL is unavailable, and on request. Panning and zooming write the
 * transform straight onto the world group, so a drag never re-renders the nodes.
 */
export default function Graph2D({
  nodes,
  edges,
  visible,
  colourOf,
  selected,
  focus,
  centre,
  onSelect,
  onOpen,
  ref,
}: GraphViewProps & { ref?: Ref<GraphViewHandle> }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hovered, setHovered] = useState<string | null>(null);
  const [showLabels, setShowLabels] = useState(false);
  const [ready, setReady] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<SVGGElement>(null);
  const view = useRef<View | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  const gesture = useRef<{ moved: boolean; distance: number | null }>({
    moved: false,
    distance: null,
  });

  const space = useRef<() => boolean>(() => false);
  const touched = useRef(false);
  const frame = useRef<number | null>(null);

  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const neighbours = useMemo(() => adjacency(edges), [edges]);

  const visibleNodes = useMemo(
    () => nodes.filter((node) => visible.has(node.id)),
    [nodes, visible],
  );

  const box = useMemo(() => bounds(nodes), [nodes]);

  const visibleEdges = useMemo(
    () => edges.filter((edge) => visible.has(edge.source) && visible.has(edge.target)),
    [edges, visible],
  );

  const active = selected && visible.has(selected) ? selected : undefined;
  const adjacent = (active && neighbours.get(active)) || new Set<string>();
  const hoverAdjacent = (hovered && neighbours.get(hovered)) || new Set<string>();

  function apply(next: View) {
    view.current = next;
    world.current?.setAttribute("transform", `translate(${next.x} ${next.y}) scale(${next.k})`);
    setShowLabels(next.k >= labelZoom);

    if (!ready) setReady(true);
  }

  useEffect(() => {
    const element = stage.current;

    if (!element) return undefined;

    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });

    observer.observe(element);

    // React wheel listeners are passive; cancel native scrolling on the stage itself.
    const preventScroll = (event: WheelEvent) => event.preventDefault();
    element.addEventListener("wheel", preventScroll, { passive: false });

    const abort = new AbortController();
    space.current = holdSpace(element, abort.signal);

    return () => {
      abort.abort();
      observer.disconnect();
      element.removeEventListener("wheel", preventScroll);

      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);

  // A new focus centres on it again, even after the user has panned.
  useEffect(() => {
    touched.current = false;
  }, [focus]);

  useEffect(() => {
    if (!size.width || !size.height || touched.current) return;

    const target = focus ? byId.get(focus) : undefined;

    apply(
      target ? centreOn(target, size.width, size.height, 1.2) : fit(box, size.width, size.height),
    );
    // eslint-disable-next-line react/exhaustive-deps -- apply only writes refs and flags
  }, [box, size, focus, byId]);

  function stopFlight() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }

  function flyTo(next: View) {
    touched.current = true;
    stopFlight();

    const from = view.current;

    if (!from || reducedMotion()) {
      apply(next);

      return;
    }

    const start = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / 420);
      const eased = 1 - (1 - progress) ** 3;

      apply({
        x: from.x + (next.x - from.x) * eased,
        y: from.y + (next.y - from.y) * eased,
        k: from.k + (next.k - from.k) * eased,
      });
      frame.current = progress < 1 ? requestAnimationFrame(step) : null;
    };

    frame.current = requestAnimationFrame(step);
  }

  useEffect(() => {
    const node = centre && byId.get(centre.id);

    if (node && size.width)
      flyTo(centreOn(node, size.width, size.height, Math.max(view.current?.k ?? 1, 1.1)));
    // eslint-disable-next-line react/exhaustive-deps -- only a new request moves the view
  }, [centre]);

  function zoomed(factor: number, originX = size.width / 2, originY = size.height / 2) {
    const current = view.current;

    if (!current) return null;

    const k = clampZoom(current.k * factor);
    const ratio = k / current.k;

    return {
      k,
      x: originX - (originX - current.x) * ratio,
      y: originY - (originY - current.y) * ratio,
    };
  }

  function zoomNow(factor: number, originX?: number, originY?: number) {
    const next = zoomed(factor, originX, originY);

    if (!next) return;
    touched.current = true;
    stopFlight();
    apply(next);
  }

  useImperativeHandle(ref, () => ({
    zoomBy: (factor) => {
      const next = zoomed(factor);

      if (next) flyTo(next);
    },
    fit: () => {
      if (size.width && size.height) flyTo(fit(box, size.width, size.height));
    },
  }));

  function localPoint(event: { clientX: number; clientY: number }) {
    const rect = stage.current?.getBoundingClientRect();

    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    stopFlight();
    pointers.current.set(event.pointerId, localPoint(event));

    if (pointers.current.size === 1) {
      // With Space the press only moves the view: it selects nothing.
      gesture.current = { moved: space.current(), distance: null };
    } else {
      const [a, b] = [...pointers.current.values()];

      if (a && b) gesture.current = { moved: true, distance: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);
    const current = view.current;

    if (!previous || !current) return;

    const point = localPoint(event);

    if (pointers.current.size === 2) {
      pointers.current.set(event.pointerId, point);
      const [a, b] = [...pointers.current.values()];

      if (!a || !b) return;

      const distance = Math.hypot(a.x - b.x, a.y - b.y);

      if (gesture.current.distance)
        zoomNow(distance / gesture.current.distance, (a.x + b.x) / 2, (a.y + b.y) / 2);

      gesture.current = { moved: true, distance };

      return;
    }

    const dx = point.x - previous.x;
    const dy = point.y - previous.y;

    if (Math.abs(dx) + Math.abs(dy) > 0) {
      if (!gesture.current.moved && Math.hypot(dx, dy) < 2) return;
      // Capture only once a drag starts so clicks and double-clicks keep their node target.
      event.currentTarget.setPointerCapture(event.pointerId);
      pointers.current.set(event.pointerId, point);
      gesture.current.moved = true;
      touched.current = true;
      apply({ ...current, x: current.x + dx, y: current.y + dy });
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);

    if (pointers.current.size < 2) gesture.current.distance = null;

    if (gesture.current.moved) return;

    onSelect(nodeIdAt(event.target) ?? undefined);
  }

  function onWheel(event: ReactWheelEvent<HTMLDivElement>) {
    const point = localPoint(event);

    zoomNow(Math.exp(-wheelPixels(event, size.height) * 0.0015), point.x, point.y);
  }

  const initial = view.current;

  return (
    <div
      ref={stage}
      data-graph-stage
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId);
        gesture.current = { moved: true, distance: null };
      }}
      onPointerLeave={(event) => {
        // A press that leaves before a drag starts gets no pointerup here; forget it so the next
        // press is not taken for a second finger.
        if (!event.currentTarget.hasPointerCapture(event.pointerId))
          pointers.current.delete(event.pointerId);
      }}
      onWheel={onWheel}
      onDoubleClick={(event) => {
        const id = nodeIdAt(event.target);

        if (id && !space.current()) onOpen(id);
      }}
    >
      <svg
        role="img"
        aria-label={`Graph of ${visibleNodes.length} ${visibleNodes.length === 1 ? "page" : "pages"} and ${visibleEdges.length} ${visibleEdges.length === 1 ? "link" : "links"}`}
        width="100%"
        height="100%"
      >
        <g
          ref={world}
          data-graph-world
          visibility={ready ? undefined : "hidden"}
          transform={
            initial ? `translate(${initial.x} ${initial.y}) scale(${initial.k})` : undefined
          }
        >
          <g data-graph-edges>
            {visibleEdges.map((edge) => {
              const source = byId.get(edge.source);
              const target = byId.get(edge.target);

              if (!source || !target) return null;

              const lit =
                (active && (edge.source === active || edge.target === active)) ||
                (hovered && (edge.source === hovered || edge.target === hovered));

              return (
                <line
                  key={`${edge.source}|${edge.target}`}
                  x1={source.x}
                  y1={source.y}
                  x2={target.x}
                  y2={target.y}
                  data-lit={lit ? "" : undefined}
                  data-dim={active && !lit ? "" : undefined}
                />
              );
            })}
          </g>
          <g data-graph-nodes>
            {visibleNodes.map((node) => {
              const focused = node.id === active;
              const near = adjacent.has(node.id) || hoverAdjacent.has(node.id);
              const dim = active && !focused && !adjacent.has(node.id);

              const label =
                focused || near || node.id === hovered || showLabels || node.radius >= 14;

              return (
                <g
                  key={node.id}
                  data-node-id={node.id}
                  data-focused={focused ? "" : undefined}
                  data-dim={dim ? "" : undefined}
                  transform={`translate(${node.x} ${node.y})`}
                  onPointerEnter={() => setHovered(node.id)}
                  onPointerLeave={() => setHovered(null)}
                >
                  <circle r={node.radius} data-collection-color={colourOf(node.collection)} />
                  {label && (
                    <text y={node.radius + 14} textAnchor="middle">
                      {node.title.length > 32 ? `${node.title.slice(0, 31)}…` : node.title}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </g>
      </svg>
    </div>
  );
}
