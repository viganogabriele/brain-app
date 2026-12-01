import type { Collection, GraphNode } from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, Maximize2, Minus, Plus, Search, Waypoints, X } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import "./graph.css";

import { useGraph, useMeta } from "../../lib/queries.ts";
import { ReadState } from "../collection/read-state.tsx";
import { Button } from "../ui/button.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { Input } from "../ui/input.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import {
  layoutGraph,
  linkCountsByCollection,
  neighbours,
  type GraphLayout,
  type PlacedNode,
} from "./graph-model.ts";

interface View {
  x: number;
  y: number;
  k: number;
}

const minZoom = 0.15;
const maxZoom = 4;

function clampZoom(k: number) {
  return Math.min(maxZoom, Math.max(minZoom, k));
}

function fit(bounds: GraphLayout["bounds"], width: number, height: number): View {
  const k = clampZoom(Math.min(width / bounds.width, height / bounds.height, 1.6));

  return {
    k,
    x: width / 2 - (bounds.x + bounds.width / 2) * k,
    y: height / 2 - (bounds.y + bounds.height / 2) * k,
  };
}

function centreOn(node: PlacedNode, width: number, height: number, k: number): View {
  return { k, x: width / 2 - node.x * k, y: height / 2 - node.y * k };
}

function colourOf(collections: Map<string, Collection>, name: string | null) {
  return collections.get(name ?? "")?.color ?? "white";
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function reducedMotion() {
  return (
    document.documentElement.dataset.motion === "none" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

/** Wheel delta in pixels, whatever unit the device reports (lines on most mouse wheels in Firefox). */
function wheelPixels(event: { deltaY: number; deltaMode: number }, pageHeight: number) {
  if (event.deltaMode === 1) return event.deltaY * 16;

  if (event.deltaMode === 2) return event.deltaY * pageHeight;

  return event.deltaY;
}

function NodeButton({
  node,
  colour,
  onSelect,
  detail,
}: {
  node: GraphNode;
  colour: string;
  onSelect: (id: string) => void;
  detail?: string;
}) {
  return (
    <button type="button" data-graph-node-button onClick={() => onSelect(node.id)}>
      <span data-graph-dot data-collection-color={colour} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{node.title}</span>
      {detail && <span className="shrink-0 text-xs text-muted-foreground">{detail}</span>}
    </button>
  );
}

export function GraphPage({ focus }: { focus?: string }) {
  const query = useGraph();
  const meta = useMeta();
  const navigate = useNavigate();
  const [hidden, setHidden] = useState<ReadonlySet<string | null>>(new Set());
  const [selected, setSelected] = useState<string | undefined>(focus);
  const [hovered, setHovered] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeMatch, setActiveMatch] = useState(0);
  const [searching, setSearching] = useState(false);
  const [focusSeen, setFocusSeen] = useState(focus);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  const gesture = useRef<{ moved: boolean; distance: number | null }>({
    moved: false,
    distance: null,
  });

  const touched = useRef(false);
  const frame = useRef<number | null>(null);
  const resultsId = useId();

  // A new `focus` in the URL (the page stays mounted) selects that page.
  if (focus !== focusSeen) {
    setFocusSeen(focus);
    setSelected(focus);
  }

  const collections = useMemo(
    () => new Map(meta.data?.collections.map((collection) => [collection.name, collection])),
    [meta.data],
  );

  const layout = useMemo(() => (query.data ? layoutGraph(query.data) : null), [query.data]);
  const byId = useMemo(() => new Map(layout?.nodes.map((node) => [node.id, node])), [layout]);

  const groups = useMemo(() => {
    const counts = new Map<string | null, number>();

    for (const node of query.data?.nodes ?? [])
      counts.set(node.collection, (counts.get(node.collection) ?? 0) + 1);

    return [
      ...(meta.data?.collections ?? []).flatMap((collection) =>
        counts.has(collection.name)
          ? [
              {
                name: collection.name,
                label: collection.label,
                count: counts.get(collection.name) ?? 0,
              },
            ]
          : [],
      ),
      ...(counts.has(null) ? [{ name: null, label: "Notes", count: counts.get(null) ?? 0 }] : []),
    ];
  }, [query.data, meta.data]);

  const visibleNodes = layout?.nodes.filter((node) => !hidden.has(node.collection)) ?? [];
  const visibleIds = new Set(visibleNodes.map((node) => node.id));

  const visibleEdges =
    layout?.edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)) ??
    [];

  const active = selected && visibleIds.has(selected) ? byId.get(selected) : undefined;
  const adjacent = active && query.data ? neighbours(query.data, active.id) : new Set<string>();
  const hoverAdjacent = hovered && query.data ? neighbours(query.data, hovered) : new Set<string>();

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

    return () => {
      observer.disconnect();
      element.removeEventListener("wheel", preventScroll);

      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [layout]);

  // …and centres on it again, even after the user has panned.
  useEffect(() => {
    touched.current = false;
  }, [focus]);

  useEffect(() => {
    if (!layout || !size.width || !size.height || touched.current) return;

    const target = focus ? byId.get(focus) : undefined;

    setView(
      target
        ? centreOn(target, size.width, size.height, 1.2)
        : fit(layout.bounds, size.width, size.height),
    );
  }, [layout, size, focus, byId]);

  function stopFlight() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }

  function flyTo(next: View) {
    touched.current = true;
    stopFlight();

    const from = view;

    if (!from || reducedMotion()) {
      setView(next);

      return;
    }

    const start = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / 420);
      const eased = 1 - (1 - progress) ** 3;

      setView({
        x: from.x + (next.x - from.x) * eased,
        y: from.y + (next.y - from.y) * eased,
        k: from.k + (next.k - from.k) * eased,
      });
      frame.current = progress < 1 ? requestAnimationFrame(step) : null;
    };

    frame.current = requestAnimationFrame(step);
  }

  function select(id: string, centre = true) {
    setSelected(id);
    const node = byId.get(id);

    // A connected page can sit in a hidden collection; show it rather than select something unseen.
    if (node && hidden.has(node.collection)) {
      const next = new Set(hidden);
      next.delete(node.collection);
      setHidden(next);
    }

    if (centre && node && size.width)
      flyTo(centreOn(node, size.width, size.height, Math.max(view?.k ?? 1, 1.1)));
  }

  function zoomed(factor: number, originX = size.width / 2, originY = size.height / 2) {
    if (!view) return null;

    const k = clampZoom(view.k * factor);
    const ratio = k / view.k;

    return { k, x: originX - (originX - view.x) * ratio, y: originY - (originY - view.y) * ratio };
  }

  function zoomNow(factor: number, originX?: number, originY?: number) {
    const next = zoomed(factor, originX, originY);

    if (!next) return;
    touched.current = true;
    stopFlight();
    setView(next);
  }

  function localPoint(event: { clientX: number; clientY: number }) {
    const rect = stage.current?.getBoundingClientRect();

    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    stopFlight();
    pointers.current.set(event.pointerId, localPoint(event));

    if (pointers.current.size === 1) gesture.current = { moved: false, distance: null };
    else {
      const [a, b] = [...pointers.current.values()];

      if (a && b) gesture.current = { moved: true, distance: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);

    if (!previous || !view) return;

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
      setView({ ...view, x: view.x + dx, y: view.y + dy });
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);

    if (pointers.current.size < 2) gesture.current.distance = null;

    if (gesture.current.moved) return;

    const target = event.target;

    const id =
      target instanceof Element
        ? target.closest("[data-node-id]")?.getAttribute("data-node-id")
        : null;

    if (id) select(id, false);
    else setSelected(undefined);
  }

  function onWheel(event: ReactWheelEvent<HTMLDivElement>) {
    const point = localPoint(event);

    zoomNow(Math.exp(-wheelPixels(event, size.height) * 0.0015), point.x, point.y);
  }

  const needle = search.trim().toLocaleLowerCase();

  const matches = needle
    ? visibleNodes
        .filter((node) => `${node.title} ${node.slug}`.toLocaleLowerCase().includes(needle))
        .slice(0, 8)
    : [];

  const resultsOpen = searching && needle.length > 0;
  const highlighted = matches.length ? Math.min(activeMatch, matches.length - 1) : -1;

  function choose(id: string) {
    select(id);
    setSearch("");
    setActiveMatch(0);
  }

  const hubs = visibleNodes
    .toSorted((a, b) => b.linkCount - a.linkCount)
    .filter((node) => node.linkCount > 0)
    .slice(0, 6);

  const orphans = visibleNodes.filter((node) => node.linkCount === 0).length;
  const counts = active && query.data ? linkCountsByCollection(query.data, active.id) : null;

  const related = active
    ? [...adjacent]
        .flatMap((id) => byId.get(id) ?? [])
        .toSorted((a, b) => a.title.localeCompare(b.title))
    : [];

  const showLabels = (view?.k ?? 1) >= 1.3;

  return (
    <div className="page-content" data-graph-page>
      <PageHeader
        title="Graph"
        icon={<Waypoints aria-hidden="true" className="size-6 text-primary" />}
        description={
          layout
            ? `${plural(layout.nodes.length, "page", "pages")} · ${plural(layout.edges.length, "link", "links")}`
            : undefined
        }
      />
      <ReadState
        pending={query.isPending || meta.isPending}
        error={query.error ?? meta.error}
        retry={() => {
          void query.refetch();
          void meta.refetch();
        }}
      />
      {layout && layout.nodes.length === 0 && (
        <EmptyState
          icon={Waypoints}
          title="Nothing to map yet"
          description="Pages appear here once the vault has Markdown files."
        />
      )}
      {layout && layout.nodes.length > 0 && (
        <>
          <div data-graph-toolbar>
            <div data-graph-search>
              <Search aria-hidden="true" className="size-4 text-muted-foreground" />
              <Input
                type="search"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={resultsOpen}
                aria-controls={resultsId}
                aria-activedescendant={
                  resultsOpen && highlighted >= 0 ? `${resultsId}-${highlighted}` : undefined
                }
                aria-label="Find a page in the graph"
                placeholder="Find a page…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setActiveMatch(0);
                  setSearching(true);
                }}
                onFocus={() => setSearching(true)}
                onBlur={() => setSearching(false)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();

                    if (matches.length)
                      setActiveMatch(
                        (highlighted + (event.key === "ArrowDown" ? 1 : -1) + matches.length) %
                          matches.length,
                      );
                  } else if (event.key === "Enter") {
                    const match = matches[highlighted];

                    if (match) choose(match.id);
                  } else if (event.key === "Escape" && search) {
                    event.preventDefault();
                    setSearch("");
                    setActiveMatch(0);
                  }
                }}
              />
              {resultsOpen && (
                <ul id={resultsId} role="listbox" aria-label="Matching pages" data-graph-results>
                  {matches.length ? (
                    matches.map((node, index) => (
                      <li
                        key={node.id}
                        id={`${resultsId}-${index}`}
                        role="option"
                        aria-selected={index === highlighted}
                        data-graph-node-button
                        // Keep focus in the input so the list stays a combobox popup.
                        onPointerDown={(event) => event.preventDefault()}
                        onPointerEnter={() => setActiveMatch(index)}
                        onClick={() => choose(node.id)}
                      >
                        <span
                          data-graph-dot
                          data-collection-color={colourOf(collections, node.collection)}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate">{node.title}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {collections.get(node.collection ?? "")?.label ?? "Notes"}
                        </span>
                      </li>
                    ))
                  ) : (
                    <li role="presentation" data-graph-results-empty>
                      No visible page matches “{search.trim()}”
                    </li>
                  )}
                </ul>
              )}
            </div>
            <div data-graph-filters role="group" aria-label="Collections">
              {groups.map((group) => (
                <button
                  key={group.name ?? "notes"}
                  type="button"
                  data-graph-chip
                  aria-pressed={!hidden.has(group.name)}
                  onClick={() => {
                    const next = new Set(hidden);

                    if (next.has(group.name)) next.delete(group.name);
                    else next.add(group.name);
                    setHidden(next);
                  }}
                >
                  <span
                    data-graph-dot
                    data-collection-color={colourOf(collections, group.name)}
                    aria-hidden="true"
                  />
                  {group.label}
                  <span className="tabular-nums text-muted-foreground">{group.count}</span>
                </button>
              ))}
            </div>
          </div>
          <div data-graph-layout>
            <div data-graph-canvas>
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
                  // A press that leaves before a drag starts gets no pointerup here; forget it so
                  // the next press is not taken for a second finger.
                  if (!event.currentTarget.hasPointerCapture(event.pointerId))
                    pointers.current.delete(event.pointerId);
                }}
                onWheel={onWheel}
                onDoubleClick={(event) => {
                  const target = event.target;

                  const id =
                    target instanceof Element
                      ? target.closest("[data-node-id]")?.getAttribute("data-node-id")
                      : null;

                  if (id) void navigate({ to: "/items/$", params: { _splat: id } });
                }}
              >
                <svg
                  role="img"
                  aria-label={`Graph of ${plural(visibleNodes.length, "page", "pages")} and ${plural(visibleEdges.length, "link", "links")}`}
                  width="100%"
                  height="100%"
                >
                  {view && (
                    <g
                      data-graph-world
                      transform={`translate(${view.x} ${view.y}) scale(${view.k})`}
                    >
                      <g data-graph-edges>
                        {visibleEdges.map((edge) => {
                          const source = byId.get(edge.source);
                          const target = byId.get(edge.target);

                          if (!source || !target) return null;

                          const lit =
                            (active && (edge.source === active.id || edge.target === active.id)) ||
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
                          const focused = node.id === active?.id;
                          const near = adjacent.has(node.id) || hoverAdjacent.has(node.id);
                          const dim = active && !focused && !adjacent.has(node.id);

                          const label =
                            focused ||
                            near ||
                            node.id === hovered ||
                            showLabels ||
                            node.radius >= 14;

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
                              <circle
                                r={node.radius}
                                data-collection-color={colourOf(collections, node.collection)}
                              />
                              {label && (
                                <text y={node.radius + 14} textAnchor="middle">
                                  {node.title.length > 32
                                    ? `${node.title.slice(0, 31)}…`
                                    : node.title}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </g>
                    </g>
                  )}
                </svg>
              </div>
              <div data-graph-zoom role="group" aria-label="Zoom">
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="Zoom in"
                  onClick={() => {
                    const next = zoomed(1.3);

                    if (next) flyTo(next);
                  }}
                >
                  <Plus />
                </Button>
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="Zoom out"
                  onClick={() => {
                    const next = zoomed(1 / 1.3);

                    if (next) flyTo(next);
                  }}
                >
                  <Minus />
                </Button>
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="Fit graph"
                  onClick={() => {
                    if (size.width && size.height)
                      flyTo(fit(layout.bounds, size.width, size.height));
                  }}
                >
                  <Maximize2 />
                </Button>
              </div>
              <p data-graph-hint>
                Drag to pan · scroll or pinch to zoom · double-click opens a page
              </p>
            </div>
            <aside data-graph-card aria-label={active ? "Selected page" : "Most connected pages"}>
              {active ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-2">
                      <p data-graph-card-collection>
                        <span
                          data-graph-dot
                          data-collection-color={colourOf(collections, active.collection)}
                          aria-hidden="true"
                        />
                        {collections.get(active.collection ?? "")?.label ?? "Notes"}
                      </p>
                      <h2 data-graph-card-title>{active.title}</h2>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Clear selection"
                      onClick={() => setSelected(undefined)}
                    >
                      <X />
                    </Button>
                  </div>
                  <Button asChild>
                    <Link to="/items/$" params={{ _splat: active.id }}>
                      Open page
                      <ArrowUpRight aria-hidden="true" />
                    </Link>
                  </Button>
                  {counts && counts.size > 0 && (
                    <dl data-graph-counts>
                      {[...counts].map(([name, count]) => (
                        <div key={name ?? "notes"}>
                          <dt>
                            <span
                              data-graph-dot
                              data-collection-color={colourOf(collections, name)}
                              aria-hidden="true"
                            />
                            {collections.get(name ?? "")?.label ?? "Notes"}
                          </dt>
                          <dd className="tabular-nums">{count}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <div className="min-w-0 space-y-1">
                    <h3 data-graph-card-heading>Connected pages</h3>
                    {related.length ? (
                      <ul data-graph-list>
                        {related.map((node) => (
                          <li key={node.id}>
                            <NodeButton
                              node={node}
                              colour={colourOf(collections, node.collection)}
                              onSelect={select}
                            />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        No links to or from this page yet.
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <h2 data-graph-card-title>Most connected</h2>
                    <p className="text-sm text-muted-foreground">
                      Select a page to see what it links to.
                      {orphans > 0 && ` ${plural(orphans, "page has", "pages have")} no links yet.`}
                    </p>
                  </div>
                  {hubs.length ? (
                    <ul data-graph-list>
                      {hubs.map((node) => (
                        <li key={node.id}>
                          <NodeButton
                            node={node}
                            colour={colourOf(collections, node.collection)}
                            detail={plural(node.linkCount, "link", "links")}
                            onSelect={select}
                          />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No links between visible pages yet.
                    </p>
                  )}
                </>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
