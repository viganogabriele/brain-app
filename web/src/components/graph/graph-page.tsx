import type { Graph, GraphNode } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, Link2, Network, Users } from "lucide-react";
import "./graph.css";
import { useGraph, useMeta } from "../../lib/queries.ts";
import { PageHeader } from "../ui/page-header.tsx";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { Disclosure } from "../ui/disclosure.tsx";
import { SelectField } from "../ui/select-field.tsx";
import { isPeople } from "../collection/presentation.ts";
import { ReadState } from "../collection/read-state.tsx";
import { isPerson, neighbours, personConnections } from "./graph-model.ts";

function ItemLink({ node }: { node: GraphNode }) {
  return (
    <Link className="source-link" to="/items/$" params={{ _splat: node.id }}>
      {node.title}
      <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
    </Link>
  );
}

function Connections({
  node,
  graph,
  contacts,
  onSelect,
}: {
  node: GraphNode;
  graph: Graph;
  contacts: ReadonlySet<string>;
  onSelect: (path: string) => void;
}) {
  const adjacent = neighbours(graph, node.id);
  const related = graph.nodes.filter((entry) => adjacent.has(entry.id));
  const people = isPerson(node, contacts) ? personConnections(graph, node.id, contacts) : [];

  return (
    <section className="relationship-focus" aria-label="Selected node">
      <div className="section-heading">
        <div className="flex min-w-0 items-center gap-3">
          <span className="person-avatar" aria-hidden="true">
            {node.title.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="eyebrow">
              {isPerson(node, contacts) ? "Exploring connections for" : "Linked from or to"}
            </p>
            <h2 className="break-words text-xl font-semibold">{node.title}</h2>
          </div>
        </div>
        <Button asChild variant="outline">
          <Link to="/items/$" params={{ _splat: node.id }}>
            Open profile
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
      {isPerson(node, contacts) ? (
        <>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {people.length
              ? "Follow a connection below. The middle column shows the file that puts these people in the same context."
              : "No connections recorded yet. Link this profile to a person, event, or project to start building its context."}
          </p>
          {people.length > 0 && (
            <div className="space-y-4">
              {people.map(({ person, direct, contexts }) => (
                <article key={person.id} className="connection-card">
                  <div className="connection-path">
                    <span className="connection-origin">{node.title}</span>
                    <ArrowRight
                      aria-hidden="true"
                      className="connection-arrow size-4 text-muted-foreground"
                    />
                    <div className="min-w-0 space-y-1">
                      <p className="eyebrow">
                        {direct ? "Direct profile reference" : "Shared context"}
                      </p>
                      {contexts.length ? (
                        contexts.map((context) => <ItemLink key={context.id} node={context} />)
                      ) : (
                        <ItemLink node={node} />
                      )}
                    </div>
                    <ArrowRight
                      aria-hidden="true"
                      className="connection-arrow size-4 text-muted-foreground"
                    />
                    <Button
                      variant="ghost"
                      layout="row"
                      onClick={() => onSelect(person.id)}
                      aria-label={`Explore ${person.title}`}
                    >
                      <span className="min-w-0 truncate">{person.title}</span>
                      <Network aria-hidden="true" />
                    </Button>
                  </div>
                  <p className="mt-4 border-t pt-3 text-xs leading-relaxed text-muted-foreground">
                    {direct
                      ? "One profile explicitly links to the other."
                      : "These profiles are linked to the same file. This records shared context, not a confirmed personal relationship."}
                  </p>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            These items have a direct reference to or from this file.
          </p>
          {related.length === 0 && <p className="empty-state">No recorded references yet.</p>}
        </div>
      )}
      <Disclosure
        title={
          <>
            <Link2 aria-hidden="true" className="size-4" />
            All direct references <span className="text-muted-foreground">{related.length}</span>
          </>
        }
        defaultOpen={!isPerson(node, contacts)}
      >
        <ul className="divide-y">
          {related.map((entry) => (
            <li key={entry.id} className="flex min-w-0 items-center justify-between gap-3 py-3">
              <ItemLink node={entry} />
              <Button variant="ghost" size="sm" onClick={() => onSelect(entry.id)}>
                Explore
              </Button>
            </li>
          ))}
        </ul>
        {!related.length && <p className="text-sm text-muted-foreground">No references yet.</p>}
      </Disclosure>
    </section>
  );
}

export function GraphPage({ focus }: { focus?: string }) {
  const query = useGraph();
  const meta = useMeta();
  const [scope, setScope] = useState(focus ? "all" : "people");
  const [selected, setSelected] = useState(focus);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(40);

  const contacts = useMemo(
    () => new Set(meta.data?.collections.filter(isPeople).map((collection) => collection.name)),
    [meta.data],
  );

  const nodes =
    query.data?.nodes
      .filter(
        (node) =>
          (scope === "all" || isPerson(node, contacts)) &&
          `${node.title} ${node.slug}`.toLowerCase().includes(search.toLowerCase()),
      )
      .toSorted((a, b) => a.title.localeCompare(b.title)) ?? [];

  const active = query.data?.nodes.find((node) => node.id === selected) ?? nodes[0];

  function select(path: string) {
    setSelected(path);

    if (window.matchMedia?.("(max-width:767px)").matches)
      requestAnimationFrame(() =>
        document
          .getElementById("connection-detail")
          ?.scrollIntoView({ block: "start", behavior: "smooth" }),
      );
  }

  return (
    <div className="page-content">
      <PageHeader
        title="Relationships"
        description="Choose a person. See who shares their context. Open the note behind each connection."
        icon={<Network aria-hidden="true" className="size-5 text-primary" />}
      />
      <div className="relationship-guide">
        <span>
          <strong>1</strong> Choose a profile
        </span>
        <ArrowRight aria-hidden="true" className="size-4" />
        <span>
          <strong>2</strong> Follow the shared context
        </span>
        <ArrowRight aria-hidden="true" className="size-4" />
        <span>
          <strong>3</strong> Read the source
        </span>
      </div>
      <ReadState
        pending={query.isPending || meta.isPending}
        error={query.error ?? meta.error}
        retry={() => {
          void query.refetch();
          void meta.refetch();
        }}
      />
      {query.data && (
        <div className="relationship-layout">
          <section className="relationship-picker" aria-label="Find connections">
            <SelectField
              label="Relationship scope"
              value={scope}
              options={[
                { value: "people", label: "People" },
                { value: "all", label: "All items" },
              ]}
              onChange={(value) => {
                setScope(value);
                setSelected(undefined);
                setSearch("");
                setLimit(40);
              }}
            />
            <Input
              type="search"
              aria-label="Find a node"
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
              {nodes.slice(0, limit).map((node) => (
                <button
                  key={node.id}
                  type="button"
                  className="relationship-person"
                  aria-pressed={active?.id === node.id}
                  onClick={() => select(node.id)}
                >
                  <span className="person-avatar" aria-hidden="true">
                    {node.title.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 break-words text-left">{node.title}</span>
                </button>
              ))}
              {nodes.length > limit && (
                <Button variant="ghost" onClick={() => setLimit(limit + 40)}>
                  Show more
                </Button>
              )}
            </div>
          </section>
          <div id="connection-detail" className="min-w-0">
            {active ? (
              <Connections
                key={active.id}
                node={active}
                graph={query.data}
                contacts={contacts}
                onSelect={select}
              />
            ) : (
              <div className="empty-state">
                <Users aria-hidden="true" className="mx-auto mb-4 size-6" />
                <p>{search ? "No matching profiles." : "No profiles in this collection yet."}</p>
              </div>
            )}
          </div>
        </div>
      )}
      <Disclosure title="What creates a connection?">
        <div className="max-w-prose space-y-3 px-3 text-sm leading-relaxed text-muted-foreground">
          <p>
            A reference such as <code>[[profile-name]]</code> links two files. A direct profile
            reference is an explicit link between two profiles.
          </p>
          <p>
            When two profiles link to, or are mentioned by, the same event, project, or note, the
            explorer shows that file as their shared context. Click the context to read the
            evidence. Click another person to explore their connections.
          </p>
        </div>
      </Disclosure>
    </div>
  );
}
