import "./issues.css";

import {
  ISSUE_TYPES,
  issueStage,
  type Collection,
  type IssueType,
  type ItemDetail,
  type ProjectIssue,
} from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, CircleDot } from "lucide-react";
import { useState } from "react";

import { useIssues } from "../../lib/issues.ts";
import { useTasks } from "../../lib/tasks.ts";
import { ReadState } from "../collection/read-state.tsx";
import { Button } from "../ui/button.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { IconBadge } from "../ui/icon-badge.tsx";
import { IssueDialog } from "./issue-dialog.tsx";
import { ISSUE_TYPE_META, sortIssues, supportsProjectIssues } from "./issue-meta.ts";
import { IssueQuickAdd } from "./issue-quick-add.tsx";
import { IssueRow } from "./issue-row.tsx";

type ProjectScope = "active" | "actionable" | "evaluating" | "done" | "archived";

const SCOPES: Array<{ value: ProjectScope; label: string }> = [
  { value: "active", label: "Active" },
  { value: "actionable", label: "Actionable" },
  { value: "evaluating", label: "To evaluate" },
  { value: "done", label: "Done" },
  { value: "archived", label: "Archived" },
];

export function ProjectIssues({
  item,
  collection,
  today,
}: {
  item: ItemDetail;
  collection: Collection | undefined;
  today: string;
}) {
  const query = useIssues(item.path);
  const tasks = useTasks();
  const [scope, setScope] = useState<ProjectScope>("active");
  const [typeFilter, setTypeFilter] = useState<IssueType | "all">("all");

  const all = query.data ?? [];

  if (!supportsProjectIssues(item, collection, all.length)) return null;

  const taskMap = new Map((tasks.data ?? []).map((entry) => [entry.id, entry]));

  const active = all.filter((entry) => !entry.archived && entry.status !== "done");
  const actionable = active.filter((entry) => issueStage(entry.status) === "actionable");
  const evaluating = active.filter((entry) => issueStage(entry.status) === "evaluating");
  const done = all.filter((entry) => !entry.archived && entry.status === "done");
  const archived = all.filter((entry) => entry.archived);

  const counts: Record<ProjectScope, number> = {
    active: active.length,
    actionable: actionable.length,
    evaluating: evaluating.length,
    done: done.length,
    archived: archived.length,
  };

  const inScope =
    scope === "active"
      ? active
      : scope === "actionable"
        ? actionable
        : scope === "evaluating"
          ? evaluating
          : scope === "done"
            ? done
            : archived;

  const filtered = sortIssues(
    typeFilter === "all" ? inScope : inScope.filter((entry) => entry.type === typeFilter),
  );

  const actionableFiltered = filtered.filter((entry) => issueStage(entry.status) === "actionable");
  const evaluatingFiltered = filtered.filter((entry) => issueStage(entry.status) === "evaluating");

  function renderList(entries: ProjectIssue[]) {
    return (
      <ul data-issue-list>
        {entries.map((entry) => (
          <IssueRow
            key={entry.id}
            issue={entry}
            today={today}
            linkedTask={entry.taskId ? taskMap.get(entry.taskId) : undefined}
          />
        ))}
      </ul>
    );
  }

  return (
    <section
      data-issues-section
      className="surface-panel space-y-5 p-6"
      aria-label="Internal issues"
    >
      <div data-issues-section-header>
        <div data-issues-section-title>
          <IconBadge icon={CircleDot} tone="muted" size="sm" />
          <div className="min-w-0">
            <h2 className="text-base font-medium">Internal issues</h2>
            <p className="text-xs text-muted-foreground">
              {actionable.length > 0 || evaluating.length > 0 ? (
                <span data-issues-summary>
                  <span data-tone="actionable">{actionable.length} actionable</span>
                  <span data-tone="evaluating">{evaluating.length} to evaluate</span>
                </span>
              ) : (
                "Private to your Second Brain — independent of GitHub issues."
              )}
            </p>
          </div>
        </div>

        <div data-issues-section-actions>
          <Button asChild variant="ghost" size="sm">
            <Link to="/issues" search={{ project: item.path }}>
              All issues
              <ArrowUpRight aria-hidden="true" />
            </Link>
          </Button>
          <IssueDialog
            projectPath={item.path}
            projectTitle={item.title}
            trigger={
              <Button type="button" variant="outline" size="sm">
                + New issue
              </Button>
            }
          />
        </div>
      </div>

      <IssueQuickAdd
        projectPath={item.path}
        placeholder={`Add an idea, feature, improvement or bug for ${item.title}…`}
      />

      {all.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div data-issues-scope-bar role="group" aria-label="Filter project issues by stage">
            {SCOPES.map((entry) => (
              <Button
                key={entry.value}
                type="button"
                variant={scope === entry.value ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={scope === entry.value}
                onClick={() => setScope(entry.value)}
              >
                {entry.label}
                <span data-issues-scope-count aria-hidden="true">
                  {counts[entry.value]}
                </span>
              </Button>
            ))}
          </div>

          <div data-issue-quick-chips role="group" aria-label="Filter by type">
            <button
              type="button"
              data-issue-chip
              aria-pressed={typeFilter === "all"}
              onClick={() => setTypeFilter("all")}
            >
              All types
            </button>
            {ISSUE_TYPES.map((candidate) => (
              <button
                key={candidate}
                type="button"
                data-issue-chip
                aria-pressed={typeFilter === candidate}
                onClick={() => setTypeFilter(candidate)}
              >
                {ISSUE_TYPE_META[candidate].label}
              </button>
            ))}
          </div>
        </div>
      )}

      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />

      {!query.isPending && !query.isError && (
        <>
          {filtered.length === 0 ? (
            <EmptyState
              icon={CircleDot}
              title={
                all.length === 0
                  ? "No internal issues yet"
                  : typeFilter !== "all"
                    ? `No ${ISSUE_TYPE_META[typeFilter].label.toLowerCase()} issues in this view`
                    : scope === "archived"
                      ? "No archived issues"
                      : scope === "done"
                        ? "No completed issues yet"
                        : scope === "evaluating"
                          ? "No ideas waiting for evaluation"
                          : "Nothing open here"
              }
              description={
                all.length === 0
                  ? "Use the quick-add bar above to jot down ideas, proposals, features or bugs."
                  : undefined
              }
            />
          ) : scope === "active" ? (
            <div data-issue-groups>
              {actionableFiltered.length > 0 && (
                <div data-issue-group>
                  <div data-issue-group-header>
                    <span data-issue-group-dot data-stage="actionable" aria-hidden="true" />
                    <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                      Actionable work
                    </h3>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {actionableFiltered.length}
                    </span>
                  </div>
                  {renderList(actionableFiltered)}
                </div>
              )}

              {evaluatingFiltered.length > 0 && (
                <div data-issue-group>
                  <div data-issue-group-header>
                    <span data-issue-group-dot data-stage="evaluating" aria-hidden="true" />
                    <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                      Ideas to evaluate
                    </h3>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {evaluatingFiltered.length}
                    </span>
                  </div>
                  {renderList(evaluatingFiltered)}
                </div>
              )}
            </div>
          ) : (
            renderList(filtered)
          )}
        </>
      )}
    </section>
  );
}
