import type { Problem, ProblemKind } from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useState } from "react";

import { useChatDock } from "../../lib/chat-dock.tsx";
import { useProblems } from "../../lib/queries.ts";
import { PageHeader } from "../ui/page-header.tsx";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";

export function ProblemsPage() {
  const query = useProblems();
  const [kind, setKind] = useState<ProblemKind | null>(null);
  const chat = useChatDock();
  const navigate = useNavigate();
  const counts = new Map<ProblemKind, number>();
  const groups = new Map<string | null, Problem[]>();

  for (const problem of query.data ?? []) {
    counts.set(problem.kind, (counts.get(problem.kind) ?? 0) + 1);

    if (kind === null || kind === problem.kind) {
      const rows = groups.get(problem.path) ?? [];
      rows.push(problem);
      groups.set(problem.path, rows);
    }
  }

  function fix(problem: Problem) {
    const slug = problem.path?.split("/").at(-1)?.replace(/\.md$/i, "");
    chat.prefill(
      slug
        ? `Fix this problem in [[${slug}]]: ${problem.message}`
        : `Fix this problem: ${problem.message}`,
      problem.path ? [problem.path] : [],
    );
    chat.open();

    if (window.matchMedia?.("(max-width: 767px)").matches) void navigate({ to: "/chat" });
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <PageHeader title="Problems" count={query.data?.length} />
      {query.isPending && <p role="status">Loading problems…</p>}
      {query.isError && (
        <div role="alert">
          <p>Could not load problems.</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {query.data && (
        <>
          <div aria-label="Filter by kind" className="flex flex-wrap gap-2">
            <Button
              variant={kind === null ? "secondary" : "outline"}
              aria-pressed={kind === null}
              onClick={() => setKind(null)}
            >
              All <span className="font-mono">{query.data.length}</span>
            </Button>
            {[...counts].map(([name, count]) => (
              <Button
                key={name}
                variant={kind === name ? "secondary" : "outline"}
                aria-pressed={kind === name}
                onClick={() => setKind(kind === name ? null : name)}
              >
                {name.replaceAll("-", " ")} <span className="font-mono">{count}</span>
              </Button>
            ))}
          </div>
          {groups.size === 0 && (
            <div role="status" className="flex items-center gap-2 rounded-lg border p-4">
              <Check className="size-5 text-primary" />
              {query.data.length === 0 ? "No problems" : "No problems match this filter"}
            </div>
          )}
          {[...groups].map(([path, rows]) => (
            <section
              key={path ?? ""}
              aria-label={path ?? "Other"}
              className="space-y-2 rounded-lg border bg-card p-4"
            >
              <h2>
                {path ? (
                  <Link
                    className="inline-flex min-h-11 items-center break-all font-mono text-sm text-subtle-foreground hover:text-foreground hover:underline"
                    to="/items/$"
                    params={{ _splat: path }}
                  >
                    {path}
                  </Link>
                ) : (
                  "Other"
                )}
              </h2>
              <ul className="divide-y">
                {rows.map((problem) => (
                  <li key={problem.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="space-y-2">
                      <Badge variant="secondary">{problem.kind.replaceAll("-", " ")}</Badge>
                      <p>{problem.message}</p>
                      {(problem.line !== null || problem.field !== null) && (
                        <p className="font-mono text-sm text-muted-foreground">
                          {problem.line !== null && `Line ${problem.line}`}{" "}
                          {problem.field !== null && `Field: ${problem.field}`}
                        </p>
                      )}
                    </div>
                    <Button variant="outline" onClick={() => fix(problem)}>
                      Fix
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
