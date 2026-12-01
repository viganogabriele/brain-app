import type { Collection, GraphNode } from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, Maximize2, Minus, Plus, Search, Waypoints, X } from "lucide-react";
import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import "./graph.css";

import { useGraph, useMeta } from "../../lib/queries.ts";
import { ReadState } from "../collection/read-state.tsx";
import { Button } from "../ui/button.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { Input } from "../ui/input.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import Graph2D from "./graph-2d.tsx";
import { layoutGraph, linkCountsByCollection, neighbours } from "./graph-model.ts";
import { webglAvailable, type GraphMode, type GraphViewHandle } from "./graph-view.ts";

function colourOf(collections: Map<string, Collection>, name: string | null) {
  return collections.get(name ?? "")?.color ?? "white";
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

const Graph3D = lazy(() => import("./graph-3d.tsx"));
const modeKey = "brain.graph.view";

function storedMode(): GraphMode | null {
  try {
    const value = window.localStorage.getItem(modeKey);

    return value === "2d" || value === "3d" ? value : null;
  } catch {
    return null;
  }
}

function storeMode(mode: GraphMode) {
  try {
    window.localStorage.setItem(modeKey, mode);
  } catch {
    // Private windows and blocked storage: the choice lasts until reload.
  }
}

/** Falls back to the SVG view when the 3D chunk fails to load or throws while rendering. */
class RendererBoundary extends Component<
  { onFail: () => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch() {
    this.props.onFail();
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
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
  const [centre, setCentre] = useState<{ id: string; nonce: number } | undefined>();
  const [search, setSearch] = useState("");
  const [activeMatch, setActiveMatch] = useState(0);
  const [searching, setSearching] = useState(false);
  const [focusSeen, setFocusSeen] = useState(focus);
  const [canUse3d, setCanUse3d] = useState(webglAvailable);
  const [chosenMode, setChosenMode] = useState<GraphMode | null>(storedMode);
  const renderer = useRef<GraphViewHandle>(null);
  const resultsId = useId();
  const mode: GraphMode = canUse3d && chosenMode !== "2d" ? "3d" : "2d";

  // A new `focus` in the URL (the page stays mounted) selects that page.
  if (focus !== focusSeen) {
    setFocusSeen(focus);
    setSelected(focus);
  }

  const collections = useMemo(
    () => new Map(meta.data?.collections.map((collection) => [collection.name, collection])),
    [meta.data],
  );

  const colourFor = useCallback(
    (name: string | null) => colourOf(collections, name),
    [collections],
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

  const visibleNodes = useMemo(
    () => layout?.nodes.filter((node) => !hidden.has(node.collection)) ?? [],
    [layout, hidden],
  );

  const visibleIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);

  const visibleEdgeCount =
    layout?.edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target))
      .length ?? 0;

  const active = selected && visibleIds.has(selected) ? byId.get(selected) : undefined;
  const adjacent = active && query.data ? neighbours(query.data, active.id) : new Set<string>();

  function select(id: string | undefined, bringIntoView = false) {
    setSelected(id);

    if (!id) return;
    const node = byId.get(id);

    // A connected page can sit in a hidden collection; show it rather than select something unseen.
    if (node && hidden.has(node.collection)) {
      const next = new Set(hidden);
      next.delete(node.collection);
      setHidden(next);
    }

    if (bringIntoView) setCentre((previous) => ({ id, nonce: (previous?.nonce ?? 0) + 1 }));
  }

  const showInView = (id: string) => select(id, true);
  const open = (id: string) => void navigate({ to: "/items/$", params: { _splat: id } });

  function chooseMode(next: GraphMode) {
    setChosenMode(next);
    storeMode(next);
  }

  const fallBack = useCallback(() => setCanUse3d(false), []);
  const needle = search.trim().toLocaleLowerCase();

  const matches = needle
    ? visibleNodes
        .filter((node) => `${node.title} ${node.slug}`.toLocaleLowerCase().includes(needle))
        .slice(0, 8)
    : [];

  const resultsOpen = searching && needle.length > 0;
  const highlighted = matches.length ? Math.min(activeMatch, matches.length - 1) : -1;

  function choose(id: string) {
    showInView(id);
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

  const view = layout && {
    nodes: layout.nodes,
    edges: layout.edges,
    visible: visibleIds,
    colourOf: colourFor,
    selected: active?.id,
    focus,
    centre,
    onSelect: select,
    onOpen: open,
  };

  return (
    <div
      className="page-content"
      data-graph-page
      onKeyDown={(event) => {
        const typing = event.target instanceof HTMLInputElement;

        if (event.key === "Escape" && selected && !typing && !event.defaultPrevented) {
          setSelected(undefined);
        }
      }}
    >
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
      {layout && view && layout.nodes.length > 0 && (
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
                          data-collection-color={colourFor(node.collection)}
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
                    data-collection-color={colourFor(group.name)}
                    aria-hidden="true"
                  />
                  {group.label}
                  <span className="tabular-nums text-muted-foreground">{group.count}</span>
                </button>
              ))}
            </div>
          </div>
          <div data-graph-layout>
            <div data-graph-canvas data-mode={mode}>
              {mode === "3d" ? (
                <RendererBoundary onFail={fallBack}>
                  <Suspense fallback={<p data-graph-loading>Waking the graph…</p>}>
                    <Graph3D {...view} ref={renderer} onFail={fallBack} />
                  </Suspense>
                </RendererBoundary>
              ) : (
                <Graph2D {...view} ref={renderer} />
              )}
              {mode === "3d" && (
                <p className="sr-only" role="status">
                  {`3D graph of ${plural(visibleNodes.length, "page", "pages")} and ${plural(visibleEdgeCount, "link", "links")}`}
                </p>
              )}
              <div data-graph-mode role="group" aria-label="View">
                {(["2d", "3d"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={mode === option}
                    disabled={option === "3d" && !canUse3d}
                    title={option === "3d" && !canUse3d ? "3D needs WebGL" : undefined}
                    onClick={() => chooseMode(option)}
                  >
                    {option.toUpperCase()}
                  </button>
                ))}
              </div>
              <div data-graph-zoom role="group" aria-label="Zoom">
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="Zoom in"
                  onClick={() => renderer.current?.zoomBy(1.3)}
                >
                  <Plus />
                </Button>
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="Zoom out"
                  onClick={() => renderer.current?.zoomBy(1 / 1.3)}
                >
                  <Minus />
                </Button>
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="Fit graph"
                  onClick={() => renderer.current?.fit()}
                >
                  <Maximize2 />
                </Button>
              </div>
              <p data-graph-hint>
                {mode === "3d"
                  ? "Drag to orbit · right-drag to pan · scroll to zoom · click a selected page to open it"
                  : "Drag to pan · scroll or pinch to zoom · double-click opens a page"}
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
                          data-collection-color={colourFor(active.collection)}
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
                              data-collection-color={colourFor(name)}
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
                              colour={colourFor(node.collection)}
                              onSelect={showInView}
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
                            colour={colourFor(node.collection)}
                            detail={plural(node.linkCount, "link", "links")}
                            onSelect={showInView}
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
