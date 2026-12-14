import "./problems.css";

import type { Collection, Problem, ProblemKind } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { CircleCheck, FileWarning, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { collectionDotClass } from "../../lib/collections.ts";
import { useMeta, useProblems } from "../../lib/queries.ts";
import { cn } from "../../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import { ReadState } from "../collection/read-state.tsx";

const kindLabels: Record<ProblemKind, string> = {
  "unresolved-link": "Unresolved link",
  "duplicate-slug": "Duplicate slug",
  "duplicate-alias": "Duplicate alias",
  frontmatter: "Frontmatter",
  "missing-required": "Missing field",
  "enum-value": "Unknown value",
  "wrong-type": "Wrong type",
  check: "Check",
};

const kindOrder = Object.keys(kindLabels);

function collectionFor(path: string | null, collections: Collection[]) {
  if (!path) return undefined;

  return collections
    .filter((collection) => path.startsWith(`${collection.folder}/`))
    .toSorted((a, b) => b.folder.length - a.folder.length)[0];
}

function location(problem: Problem) {
  return [
    problem.line !== null ? `Line ${problem.line}` : null,
    problem.field !== null ? `Field: ${problem.field}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function ProblemsPage() {
  const query = useProblems();
  const meta = useMeta();
  const [chosenKind, setKind] = useState<ProblemKind | null>(null);

  const collections = meta.data?.collections ?? [];
  const counts = new Map<ProblemKind, number>();
  const groups = new Map<string | null, Problem[]>();

  for (const problem of query.data ?? [])
    counts.set(problem.kind, (counts.get(problem.kind) ?? 0) + 1);

  // A filter whose last problem was just fixed (live update) falls back to All.
  const kind = chosenKind !== null && counts.has(chosenKind) ? chosenKind : null;

  for (const problem of query.data ?? []) {
    if (kind === null || kind === problem.kind) {
      const rows = groups.get(problem.path) ?? [];
      rows.push(problem);
      groups.set(problem.path, rows);
    }
  }

  const ordered = [...groups].toSorted(
    ([a], [b]) => Number(a === null) - Number(b === null) || (a ?? "").localeCompare(b ?? ""),
  );

  const total = query.data?.length ?? 0;

  return (
    <div className="page-content" data-problems-page>
      <PageHeader
        title="Problems"
        icon={<TriangleAlert aria-hidden="true" className="size-6 text-warning" />}
        count={query.data?.length}
        description="Checks run after every change."
      />
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && total === 0 && (
        <EmptyState
          icon={CircleCheck}
          title="No problems"
          description="Every file passes its checks. New issues appear here as soon as they are found."
        />
      )}
      {query.data && total > 0 && (
        <>
          <div
            aria-label="Filter by kind"
            role="group"
            data-problem-filters
            className="segmented-control"
          >
            <Button variant="ghost" aria-pressed={kind === null} onClick={() => setKind(null)}>
              All <span className="tabular-nums text-muted-foreground">{total}</span>
            </Button>
            {[...counts]
              .toSorted(([a], [b]) => kindOrder.indexOf(a) - kindOrder.indexOf(b))
              .map(([name, count]) => (
                <Button
                  key={name}
                  variant="ghost"
                  aria-pressed={kind === name}
                  onClick={() => setKind(kind === name ? null : name)}
                >
                  {kindLabels[name]}{" "}
                  <span className="tabular-nums text-muted-foreground">{count}</span>
                </Button>
              ))}
          </div>
          <div data-problems-list>
            {ordered.map(([path, rows]) => {
              const collection = collectionFor(path, collections);

              return (
                <section key={path ?? ""} aria-label={path ?? "Other"} data-problem-file>
                  <header data-problem-file-header>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        path
                          ? collectionDotClass[collection?.color ?? "white"]
                          : "bg-muted-foreground",
                      )}
                    />
                    {path ? (
                      <h2 className="min-w-0">
                        <Link data-problem-file-link to="/items/$" params={{ _splat: path }}>
                          {path}
                        </Link>
                      </h2>
                    ) : (
                      <h2 data-problem-file-link>Other</h2>
                    )}
                    <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                      {rows.length} {rows.length === 1 ? "problem" : "problems"}
                    </span>
                  </header>
                  <ul>
                    {rows.map((problem) => (
                      <li key={problem.id} data-problem-row>
                        <span data-problem-kind={problem.kind}>
                          <FileWarning aria-hidden="true" className="size-3.5" />
                          {kindLabels[problem.kind]}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="break-words">{problem.message}</p>
                          {location(problem) && (
                            <p className="mt-1 font-mono text-xs text-muted-foreground">
                              {location(problem)}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
