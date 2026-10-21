import type { Graph, GraphNode } from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Network, Users } from "lucide-react";

import "./graph.css";
import { PageHeader } from "../ui/page-header.tsx";
import { useGraph, useMeta } from "../../lib/queries.ts";
import { Button } from "../ui/button.tsx";
import { isPeople } from "../collection/presentation.ts";
import { ReadState } from "../collection/read-state.tsx";
import { isPerson, neighbours, personConnections } from "./graph-model.ts";

const GraphCanvas = lazy(() => import("./graph-canvas.tsx"));

function NodeLink({ node }: { node: GraphNode }) {
  return (
    <Link
      className="inline-flex min-h-11 items-center gap-2 text-sm text-primary hover:underline"
      to="/items/$"
      params={{ _splat: node.id }}
    >
      {node.title}
      <ArrowUpRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
}

function Connections({
  node,
  graph,
  contactCollections,
}: {
  node: GraphNode;
  graph: Graph;
  contactCollections: ReadonlySet<string>;
}) {
  const region = useRef<HTMLElement>(null);

  useEffect(() => {
    if (window.matchMedia?.("(max-width: 767px)").matches) {
      region.current?.focus();
      region.current?.scrollIntoView({ block: "start" });
    }
  }, [node.id]);

  const adjacent = neighbours(graph, node.id);
  const related = graph.nodes.filter((entry) => adjacent.has(entry.id));

  const people = isPerson(node, contactCollections)
    ? personConnections(graph, node.id, contactCollections)
    : [];

  return (
    <section ref={region} tabIndex={-1} className="min-w-0 space-y-5" aria-label="Selected node">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
        <div>
          <p className="mb-1 text-xs text-muted-foreground">
            {isPerson(node, contactCollections) ? "Person" : "Selected item"}
          </p>
          <h2 className="break-words text-xl font-semibold">{node.title}</h2>
        </div>
        <Button asChild variant="outline">
          <Link to="/items/$" params={{ _splat: node.id }}>
            Open
          </Link>
        </Button>
      </div>
      {isPerson(node, contactCollections) && (
        <div className="space-y-3">
          <h3 className="text-sm font-medium">People connected through your vault</h3>
          {people.length ? (
            <ul className="space-y-3">
              {people.map(({ person, direct, contexts }) => (
                <li key={person.id} className="rounded-lg border p-4">
                  <NodeLink node={person} />
                  <p className="text-xs text-muted-foreground">
                    {direct
                      ? "Direct reference between these profiles"
                      : "Shared context · a personal relationship is not confirmed"}
                  </p>
                  {contexts.length > 0 && (
                    <div className="mt-2 flex flex-col">
                      <span className="text-xs text-muted-foreground">Both linked to</span>
                      {contexts.map((context) => (
                        <NodeLink key={context.id} node={context} />
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No connections recorded yet. Link this person to an event, project, or another person
              in a note.
            </p>
          )}
        </div>
      )}
      <details open={!isPerson(node, contactCollections)} className="rounded-lg border p-4">
        <summary className="app-disclosure w-full">
          Referenced items <span className="text-muted-foreground">{related.length}</span>
        </summary>
        <ul className="mt-3 divide-y">
          {related.map((entry) => (
            <li key={entry.id}>
              <NodeLink node={entry} />
            </li>
          ))}
        </ul>
        {related.length === 0 && (
          <p className="py-3 text-sm text-muted-foreground">No references yet.</p>
        )}
      </details>
    </section>
  );
}

export function GraphPage({ focus }: { focus?: string }) {
  const query = useGraph();
  const meta = useMeta();
  const navigate = useNavigate();
  const [scope, setScope] = useState<"people" | "all">(focus ? "all" : "people");
  const [selected, setSelected] = useState(focus);
  const [search, setSearch] = useState("");
  const [mapOpen, setMapOpen] = useState(false);
  const graph = query.data;

  const contactCollections = useMemo(
    () => new Set(meta.data?.collections.filter(isPeople).map((collection) => collection.name)),
    [meta.data],
  );

  const nodes =
    graph?.nodes.filter(
      (node) =>
        (scope === "all" || isPerson(node, contactCollections)) &&
        `${node.title} ${node.slug}`.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];

  const node = graph?.nodes.find((entry) => entry.id === selected);
  const [limit, setLimit] = useState(40);

  const map = useMemo(() => {
    if (!graph || !mapOpen) return undefined;

    if (scope === "all") return graph;
    const people = graph.nodes.filter((entry) => isPerson(entry, contactCollections));
    const seen = new Set<string>();
    const edges: Graph["edges"] = [];

    for (const person of people) {
      for (const connection of personConnections(graph, person.id, contactCollections)) {
        const key = [person.id, connection.person.id].toSorted().join("\n");

        if (!seen.has(key)) {
          seen.add(key);
          edges.push({ source: person.id, target: connection.person.id });
        }
      }
    }

    return { nodes: people, edges };
  }, [graph, scope, mapOpen, contactCollections]);

  return (
    <div className="page-content">
      <PageHeader
        title="Relationships"
        icon={<Network aria-hidden="true" className="size-5 text-primary" />}
        description="See who is connected, and the notes that explain why."
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border p-1" aria-label="Relationship scope">
          {(["people", "all"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className="app-disclosure aria-pressed:bg-accent aria-pressed:text-foreground"
              aria-pressed={scope === value}
              onClick={() => {
                setScope(value);
                setSearch("");
                setLimit(40);
              }}
            >
              {value === "people" ? "People" : "All items"}
            </button>
          ))}
        </div>
        <Button variant="outline" aria-expanded={mapOpen} onClick={() => setMapOpen(!mapOpen)}>
          {mapOpen ? "Hide map" : "Show map"}
        </Button>
      </div>
      <details className="rounded-lg border bg-card p-4">
        <summary className="app-disclosure w-full">How these connections work</summary>
        <div className="max-w-prose space-y-3 p-3 text-sm leading-relaxed text-subtle-foreground">
          <p>
            Each item is a Markdown file. A reference such as <code>[[person-name]]</code> creates a
            link between two files. Links can appear in the text or in properties.
          </p>
          <p>
            In People, a direct reference connects two profiles. People linked to the same event,
            project, or note appear as sharing that context. This does not establish that they know
            each other.
          </p>
          <p>
            Use this view to recall where you met someone, find collaborators around a project, or
            explore related notes. It only shows relationships recorded in your vault; it does not
            infer friendships. The optional map shows the same connections, with an explanation
            available by selecting a person.
          </p>
        </div>
      </details>
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {mapOpen && map && map.nodes.length > 0 && (
        <div className="relationship-map">
          <Suspense
            fallback={
              <p className="p-4" role="status">
                Loading map…
              </p>
            }
          >
            <GraphCanvas
              graph={map}
              collections={meta.data?.collections ?? []}
              selected={node?.id}
              onSelect={setSelected}
              onOpen={(path) => void navigate({ to: "/items/$", params: { _splat: path } })}
            />
          </Suspense>
          <p className="border-t p-3 text-xs text-muted-foreground">
            {scope === "people"
              ? "Lines mean a direct reference or a shared context. Select a person to see which."
              : "Each line represents a recorded reference between files."}{" "}
            Drag to pan. Scroll to zoom.
          </p>
        </div>
      )}
      {graph && (
        <div className="relationship-layout">
          <section className="min-w-0 space-y-3" aria-label="Find connections">
            <label className="sr-only" htmlFor="relationship-search">
              Find a node
            </label>
            <input
              id="relationship-search"
              className="app-control w-full"
              type="search"
              placeholder={scope === "people" ? "Find a person…" : "Find an item…"}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setLimit(40);
              }}
            />
            <p className="text-xs text-muted-foreground">
              {nodes.length} {scope === "people" ? "people" : "items"}
            </p>
            <div className="relationship-directory">
              {nodes.slice(0, limit).map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="relationship-person"
                  aria-pressed={entry.id === selected}
                  onClick={() => setSelected(entry.id)}
                >
                  <span className="person-avatar" aria-hidden="true">
                    {entry.title.slice(0, 1)}
                  </span>
                  <span className="min-w-0 break-words text-left">{entry.title}</span>
                </button>
              ))}
              {nodes.length === 0 && (
                <p className="p-4 text-sm text-muted-foreground">
                  {search
                    ? "No matching items."
                    : "No people yet. Add a people or contacts collection to explore connections."}
                </p>
              )}
              {nodes.length > limit && (
                <Button variant="ghost" onClick={() => setLimit(limit + 40)}>
                  Show more
                </Button>
              )}
            </div>
          </section>
          <div className="min-w-0">
            {node ? (
              <Connections
                key={node.id}
                node={node}
                graph={graph}
                contactCollections={contactCollections}
              />
            ) : (
              <div className="empty-state">
                <Users aria-hidden="true" className="mx-auto mb-4 size-7" />
                <p>
                  Select {scope === "people" ? "a person" : "an item"} to explore their connections.
                </p>
                <p className="mt-2 text-xs">Every connection comes with its recorded context.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
