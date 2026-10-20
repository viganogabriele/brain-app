import type { Graph, GraphNode, Collection } from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";

import { useGraph, useMeta } from "../../lib/queries.ts";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet.tsx";
import { filterGraph, findFocus, linkCountsByCollection } from "./graph-model.ts";

const GraphCanvas = lazy(() => import("./graph-canvas.tsx"));

function NodeDetails({
  node,
  graph,
  collections,
}: {
  node: GraphNode;
  graph: Graph;
  collections: Collection[];
}) {
  return (
    <div className="space-y-3 p-4">
      <h2 className="text-lg font-semibold">{node.title}</h2>
      <p className="text-sm text-subtle-foreground">
        {collections.find((entry) => entry.name === node.collection)?.label ?? "Notes"}
      </p>
      <p className="break-all font-mono text-xs text-muted-foreground">{node.id}</p>
      <h3 className="text-sm font-medium">Links by collection</h3>
      <dl className="space-y-2">
        {[...linkCountsByCollection(graph, node.id)].map(([name, count]) => (
          <div className="flex justify-between gap-3 text-sm" key={name ?? ""}>
            <dt>{collections.find((entry) => entry.name === name)?.label ?? "Notes"}</dt>
            <dd className="font-mono">{count}</dd>
          </div>
        ))}
      </dl>
      {node.linkCount === 0 && <p className="text-sm text-muted-foreground">No links</p>}
      <Button asChild>
        <Link className="min-h-11 min-w-11" to="/items/$" params={{ _splat: node.id }}>
          Open
        </Link>
      </Button>
    </div>
  );
}

export function GraphPage({ focus }: { focus?: string }) {
  const query = useGraph();
  const meta = useMeta();
  const navigate = useNavigate();
  const [hiddenCollections, setHiddenCollections] = useState(new Set<string | null>());
  const [hiddenTags, setHiddenTags] = useState(new Set<string>());
  const [selected, setSelected] = useState(focus);
  const [search, setSearch] = useState("");

  const [phone, setPhone] = useState(
    () => window.matchMedia?.("(max-width: 767px)").matches ?? false,
  );

  useEffect(() => setSelected(focus), [focus]);
  useEffect(() => {
    const media = window.matchMedia?.("(max-width: 767px)");
    const update = () => setPhone(media.matches);
    media?.addEventListener("change", update);

    return () => media?.removeEventListener("change", update);
  }, []);

  const graph = useMemo(
    () => (query.data ? filterGraph(query.data, hiddenCollections, hiddenTags) : undefined),
    [query.data, hiddenCollections, hiddenTags],
  );

  const node = graph ? findFocus(graph, selected) : undefined;
  const collections = meta.data?.collections ?? [];
  const tags = [...new Set(query.data?.nodes.flatMap((entry) => entry.tags))].toSorted();

  function toggleCollection(name: string | null) {
    setHiddenCollections((current) => {
      const next = new Set(current);

      if (next.has(name)) next.delete(name);
      else next.add(name);

      return next;
    });
  }

  function toggleTag(name: string) {
    setHiddenTags((current) => {
      const next = new Set(current);

      if (next.has(name)) next.delete(name);
      else next.add(name);

      return next;
    });
  }

  const matches = search.trim()
    ? (graph?.nodes
        .filter((entry) =>
          `${entry.title} ${entry.slug} ${entry.id}`
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        )
        .slice(0, 8) ?? [])
    : [];

  return (
    <div className="relative flex h-full min-h-96 flex-col bg-background [&_button]:min-h-11 [&_button]:min-w-11 [&_input]:min-h-11">
      <div className="absolute top-4 left-4 z-10 max-h-64 w-80 max-w-full space-y-3 overflow-auto rounded-lg border bg-card p-4">
        <h1 className="text-xl font-semibold">Graph</h1>
        <div aria-label="Filter collections" className="flex flex-wrap gap-2">
          {[
            ...collections.map((entry) => ({ name: entry.name, label: entry.label })),
            { name: null, label: "Notes" },
          ].map((entry) => (
            <Button
              key={entry.name ?? ""}
              variant={hiddenCollections.has(entry.name) ? "outline" : "secondary"}
              aria-pressed={!hiddenCollections.has(entry.name)}
              onClick={() => toggleCollection(entry.name)}
            >
              {entry.label}{" "}
              <span className="font-mono">
                {query.data?.nodes.filter((item) => item.collection === entry.name).length ?? 0}
              </span>
            </Button>
          ))}
        </div>
        {tags.length > 0 && (
          <div aria-label="Filter tags" className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <Button
                key={tag}
                variant={hiddenTags.has(tag) ? "outline" : "secondary"}
                aria-pressed={!hiddenTags.has(tag)}
                onClick={() => toggleTag(tag)}
              >
                #{tag}
              </Button>
            ))}
          </div>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();

            if (matches[0]) {
              setSelected(matches[0].id);
              setSearch("");
            }
          }}
        >
          <Input
            aria-label="Find a node"
            placeholder="Find a node…"

            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {search.trim() && (
            <ul className="max-h-48 overflow-auto">
              {matches.map((entry) => (
                <li key={entry.id}>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setSelected(entry.id);
                      setSearch("");
                    }}
                  >
                    {entry.title}
                  </Button>
                </li>
              ))}
              {matches.length === 0 && <li role="status">No matching nodes</li>}
            </ul>
          )}
        </form>
      </div>
      {query.isPending && (
        <p role="status" className="p-4">
          Loading graph…
        </p>
      )}
      {query.isError && (
        <div role="alert" className="p-4">
          <p>Could not load the graph.</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {meta.isError && (
        <p role="alert" className="p-4">
          Could not load collection labels and colours.
        </p>
      )}
      {graph && graph.nodes.length === 0 && (
        <p role="status" className="p-4">
          {query.data?.nodes.length === 0 ? "No items to show" : "No nodes match these filters"}
        </p>
      )}
      {graph && graph.nodes.length > 0 && (
        <div className="relative min-h-96 flex-1">
          <Suspense
            fallback={
              <p role="status" className="p-4">
                Loading graph canvas…
              </p>
            }
          >
            <GraphCanvas
              graph={graph}
              collections={collections}
              selected={node?.id}
              onSelect={setSelected}
              onOpen={(path) => void navigate({ to: "/items/$", params: { _splat: path } })}
            />
          </Suspense>
          {node && !phone && (
            <aside
              aria-label="Selected node"
              className="absolute top-4 right-4 w-64 rounded-lg border bg-card"
            >
              <Button variant="ghost" onClick={() => setSelected(undefined)}>
                Close
              </Button>
              <NodeDetails node={node} graph={query.data ?? graph} collections={collections} />
            </aside>
          )}
        </div>
      )}
      <Sheet
        open={phone && Boolean(node)}
        onOpenChange={(open) => {
          if (!open) setSelected(undefined);
        }}
      >
        <SheetContent side="bottom" showCloseButton={false}>
          <div className="max-h-dvh overflow-auto [&_button]:min-h-11 [&_button]:min-w-11">
            <SheetHeader>
              <SheetTitle>Selected node</SheetTitle>
              <SheetDescription>Item details and links</SheetDescription>
            </SheetHeader>
            <Button variant="ghost" onClick={() => setSelected(undefined)}>
              Close
            </Button>
            {node && graph && (
              <NodeDetails node={node} graph={query.data ?? graph} collections={collections} />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
