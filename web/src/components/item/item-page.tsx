import "./item-page.css";

import { ItemDetailSchema, linkKey, type Collection, type ItemSummary } from "@brain/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { ApiRequestError, itemApiPath } from "../../lib/api.ts";
import { useChatDock } from "../../lib/chat-dock.tsx";
import { collectionDotClass } from "../../lib/collections.ts";
import { relativeAge } from "../../lib/format.ts";
import { usePrivateMode } from "../../lib/private-mode.tsx";
import { queryKeys, useApiClient, useItem, useMeta } from "../../lib/queries.ts";
import { Markdown, type MarkdownProps } from "../markdown/markdown.tsx";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import { PropertyValue } from "./property-value.tsx";
import { PropertyRows } from "./property-rows.tsx";
import { UndoButton } from "../edit/undo-button.tsx";
import { visibleFields } from "../collection/presentation.ts";
import { SourceEditor } from "../edit/source-editor.tsx";

function CollectionBadge({ collection }: { collection?: Collection }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`size-2 rounded-full ${collectionDotClass[collection?.color ?? "white"]}`} />
      {collection?.label ?? "Notes"}
    </span>
  );
}

function Summary({
  item,
  collection,
  today,
  resolve,
}: {
  item: ItemSummary;
  collection?: Collection;
  today: string;
  resolve: MarkdownProps["resolve"];
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-subtle-foreground">
      {collection?.summary.map((name) => (
        <PropertyValue
          key={name}
          label={name}
          value={item.fields[name]}
          type={collection.fields.find((field) => field.name === name)?.type}
          today={today}
          resolve={resolve}
        />
      ))}
    </div>
  );
}

function fileBlock(path: string, body: string): string {
  const attribute = path
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

  return `<file path="${attribute}">\n${body}\n</file>`;
}

function displayBody(body: string, title: string): string {
  const lines = body.split(/\r?\n/);
  const first = lines.findIndex((line) => line.trim() !== "");
  const heading = lines[first]?.match(/^# (.*)$/)?.[1];

  if (heading?.trim().toLowerCase() === title.trim().toLowerCase()) {
    lines.splice(first, 1);
  }

  return lines.join("\n");
}

export function ItemPage({ path }: { path: string }) {
  const query = useItem(path);
  const meta = useMeta();
  const chat = useChatDock();
  const navigate = useNavigate();
  const client = useQueryClient();
  const api = useApiClient();
  const { isPrivate } = usePrivateMode();
  const [copying, setCopying] = useState(false);
  const item = query.data;

  function ask(text: string) {
    chat.prefill(text, [path]);
    chat.open();

    if (window.matchMedia?.("(max-width: 767px)").matches) {
      void navigate({ to: "/chat" });
    }
  }

  if (!item) {
    const missing = query.error instanceof ApiRequestError && query.error.status === 404;

    return (
      <div className="space-y-3 p-4 [&_button]:min-h-11">
        <h1 className="text-xl font-semibold">{missing ? "Not found or private" : "Item"}</h1>
        <p className="break-all font-mono">{path}</p>
        {query.isPending ? (
          <p role="status">Loading item…</p>
        ) : missing ? (
          <Link className="inline-flex min-h-11 items-center text-primary underline" to="/">
            Go to Today
          </Link>
        ) : (
          <div role="alert">
            <p>Could not load this item.</p>
            <Button variant="outline" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        )}
      </div>
    );
  }

  const collections = meta.data?.collections ?? [];
  const collection = collections.find((entry) => entry.name === item.collection);
  const today = meta.data?.today ?? new Date().toISOString().slice(0, 10);

  const names = [
    ...new Set([
      ...(collection ? visibleFields(collection).map((field) => field.name) : []),
      ...Object.keys(item.fields).filter(
        (name) => !["private", "language", "lang", "slug"].includes(name),
      ),
    ]),
  ];

  const metricNames =
    (collection?.fields.filter((field) => field.type === "number").length ?? 0) >= 2
      ? names.filter(
          (name) =>
            collection?.fields.find((field) => field.name === name)?.type === "number" ||
            name === "metrics_as_of",
        )
      : [];

  const resolve: MarkdownProps["resolve"] = (target) => {
    const ref = item.links.find(
      (link) => link.raw === target || linkKey(link.target) === linkKey(target),
    );

    if (!ref?.resolved) {
      return null;
    }

    const linked = item.linked.find((entry) => entry.item.path === ref.resolved);

    return {
      path: ref.resolved,
      title: linked?.item.title ?? (ref.resolved === item.path ? item.title : ref.target),
    };
  };

  const groups = [
    ...collections.map((entry) => ({ collection: entry, name: entry.name })),
    { collection: undefined, name: null },
  ];

  async function copyContext() {
    if (!item) {
      return;
    }

    setCopying(true);

    try {
      const paths = new Set(item.links.flatMap((link) => (link.resolved ? [link.resolved] : [])));

      for (const linked of item.linked) {
        if (linked.outgoing) {
          paths.add(linked.item.path);
        }
      }

      paths.delete(item.path);

      const results = await Promise.allSettled(
        [...paths].map((linkedPath) =>
          client.fetchQuery({
            queryKey: queryKeys.item(linkedPath, isPrivate),
            queryFn: () => api.get(itemApiPath(linkedPath), ItemDetailSchema),
          }),
        ),
      );

      const blocks = [fileBlock(item.path, item.body)];

      for (const result of results) {
        if (result.status === "fulfilled") {
          blocks.push(fileBlock(result.value.path, result.value.body));
        }
      }

      await navigator.clipboard.writeText(blocks.join("\n\n"));
      toast.success(`Copied ${blocks.length} ${blocks.length === 1 ? "file" : "files"} as context`);
    } catch {
      toast.error("Could not copy context");
    } finally {
      setCopying(false);
    }
  }

  return (
    <article data-item-page-container className="min-w-0 p-4 md:p-6">
      <div data-item-page-layout className="mx-auto min-w-0 max-w-7xl">
        <div data-item-page-reading className="min-w-0">
          <header data-item-page-header className="min-w-0 space-y-3 border-b pb-5">
            {collection ? (
              <Link
                className="inline-flex min-h-11 items-center text-sm text-subtle-foreground md:min-h-8"
                to="/c/$name"
                params={{ name: collection.name }}
              >
                <CollectionBadge collection={collection} />
              </Link>
            ) : (
              <Link
                className="inline-flex min-h-11 items-center text-sm text-subtle-foreground md:min-h-8"
                to="/notes"
              >
                <CollectionBadge />
              </Link>
            )}
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-words text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">
                {item.title}
              </h1>
              {item.readonly && <Badge variant="secondary">Readonly</Badge>}
            </div>
            <div className="max-w-prose">
              <Summary item={item} collection={collection} today={today} resolve={resolve} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => ask("")}>Ask about this</Button>
              <details className="item-actions">
                <summary className="app-disclosure">More actions</summary>
                <div className="flex flex-wrap gap-2 pt-3">
                  <Button variant="outline" asChild>
                    <Link to="/graph" search={{ focus: path }}>
                      Open in graph
                    </Link>
                  </Button>
                  <Button variant="outline" disabled={copying} onClick={() => void copyContext()}>
                    Copy as context
                  </Button>
                </div>
              </details>
            </div>
          </header>
          <section aria-label="Body" data-item-page-body className="min-w-0 space-y-5">
            {item.frontmatterError && (
              <div role="alert" className="rounded-lg border border-warning p-4 text-warning">
                <h2 className="font-semibold">Frontmatter warning</h2>
                <p>{item.frontmatterError}</p>
              </div>
            )}
            {item.problems.length > 0 && (
              <section aria-label="Problems" className="rounded-lg border p-4">
                <details>
                  <summary className="app-disclosure w-full">
                    {item.problems.length} {item.problems.length === 1 ? "item" : "items"} to review
                  </summary>
                  <ul>
                    {item.problems.map((problem) => (
                      <li className="flex items-center justify-between gap-2" key={problem.id}>
                        <span>{problem.message}</span>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            ask(`Fix this problem in [[${item.slug}]]: ${problem.message}`)
                          }
                        >
                          Fix
                        </Button>
                      </li>
                    ))}
                  </ul>
                </details>
              </section>
            )}
            <SourceEditor key={item.path} item={item}>
              <div className="max-w-prose text-base leading-7 [&_h1]:mt-8 [&_h1]:mb-4 [&_h2]:mt-8 [&_h2]:mb-3 [&_h3]:mt-6 [&_h3]:mb-2 [&_p]:my-5 [&_ul]:my-4 [&_ol]:my-4">
                <Markdown
                  text={displayBody(item.body, item.title).replace(
                    /\[(?!\[)([^[\]]*?):\s*(?:verify|todo|tbd)\]/gi,
                    "$1 not added yet",
                  )}
                  resolve={resolve}
                />
              </div>
            </SourceEditor>
          </section>
        </div>
        <aside data-item-page-inspector className="min-w-0 space-y-3 border-b pb-5">
          <section
            aria-label="Properties"
            data-item-page-properties
            className="min-w-0 rounded-lg border bg-card p-4"
          >
            <details>
              <summary className="panel-heading min-h-11 cursor-pointer md:min-h-8">
                Properties
              </summary>
              <PropertyRows
                names={names.filter((name) => !metricNames.includes(name))}
                item={item}
                collection={collection}
                today={today}
                resolve={resolve}
              />
            </details>
          </section>
          {metricNames.length > 0 && (
            <section className="min-w-0 rounded-lg border p-4" aria-label="Metrics">
              <details>
                <summary className="panel-heading min-h-11">Full metrics</summary>
                <PropertyRows
                  names={metricNames}
                  item={item}
                  collection={collection}
                  today={today}
                  resolve={resolve}
                />
              </details>
            </section>
          )}
          <section aria-label="Linked" className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
            <details open={item.linked.length > 0 && item.linked.length <= 4}>
              <summary className="panel-heading min-h-11 cursor-pointer">
                Related items <span>{item.linked.length}</span>
              </summary>
              {item.linked.length === 0 && <p className="text-muted-foreground">No linked items</p>}
              {groups.map((group) => {
                const rows = item.linked.filter((entry) => entry.item.collection === group.name);

                return (
                  rows.length > 0 && (
                    <div key={group.name ?? "notes"}>
                      <h3 className="flex min-w-0 items-center gap-2 text-sm">
                        <CollectionBadge collection={group.collection} />
                        <span className="font-mono text-muted-foreground">{rows.length}</span>
                      </h3>
                      <ul>
                        {rows.map((entry) => (
                          <li
                            key={entry.item.path}
                            className="min-w-0 border-t border-border/60 py-2"
                          >
                            <Link
                              className="flex min-h-11 min-w-0 items-center gap-2 rounded-md px-2 hover:bg-muted focus-visible:outline-ring"
                              to="/items/$"
                              params={{ _splat: entry.item.path }}
                            >
                              <span
                                aria-label={
                                  entry.outgoing && entry.incoming
                                    ? "Both directions"
                                    : entry.outgoing
                                      ? "Outgoing"
                                      : "Incoming"
                                }
                              >
                                {entry.outgoing && entry.incoming
                                  ? "↔"
                                  : entry.outgoing
                                    ? "→"
                                    : "←"}
                              </span>
                              <span className="min-w-0 break-words">{entry.item.title}</span>
                            </Link>
                            <div className="pl-8 text-xs text-muted-foreground [&_div]:gap-1 [&_span]:break-words">
                              <Summary
                                item={entry.item}
                                collection={group.collection}
                                today={today}
                                resolve={resolve}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                );
              })}
            </details>
          </section>
          <section aria-label="History" className="min-w-0 rounded-lg border bg-card p-4">
            <details>
              <summary className="panel-heading min-h-11 cursor-pointer">History</summary>
              {item.history.length === 0 && <p className="text-muted-foreground">No history</p>}
              <ul className="space-y-1">
                {item.history.map((commit) => (
                  <li
                    className="relative space-y-2 border-l border-border py-2 pl-4 first:pt-3"
                    key={commit.hash}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute top-4 -left-1 size-2 rounded-full bg-muted-foreground"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="outline">{commit.origin}</Badge>
                      <time
                        className="text-sm text-muted-foreground"
                        dateTime={commit.date}
                        title={commit.date}
                      >
                        {relativeAge(commit.date.slice(0, 10), today)}
                      </time>
                    </div>
                    <p className="break-all">{commit.subject}</p>
                    {commit.files.length > 0 && (
                      <ul className="space-y-1 font-mono text-xs text-muted-foreground">
                        {commit.files.map((file) => (
                          <li className="break-all" key={file}>
                            {file}
                          </li>
                        ))}
                      </ul>
                    )}
                    {commit.undoable && (
                      <UndoButton commit={commit.hash} label={`Undo ${commit.subject}`} />
                    )}
                  </li>
                ))}
              </ul>
            </details>
          </section>
        </aside>
      </div>
    </article>
  );
}
