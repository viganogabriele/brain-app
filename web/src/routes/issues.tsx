import "../components/issues/issues.css";

import {
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  ISSUE_TYPES,
  IssuePrioritySchema,
  IssueStatusSchema,
  IssueTypeSchema,
  issueStage,
  type ProjectIssue,
} from "@brain/shared";
import { createFileRoute } from "@tanstack/react-router";
import { CircleDot, RotateCcw, Search } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { z } from "zod";

import { ReadState } from "../components/collection/read-state.tsx";
import { IssueDialog } from "../components/issues/issue-dialog.tsx";
import {
  ISSUE_PRIORITY_META,
  ISSUE_STATUS_META,
  ISSUE_TYPE_META,
  buildProjectOptions,
  sortIssues,
} from "../components/issues/issue-meta.ts";
import { IssueQuickAdd } from "../components/issues/issue-quick-add.tsx";
import { IssueRow } from "../components/issues/issue-row.tsx";
import { typing } from "../components/shell/shortcuts.tsx";
import { Button } from "../components/ui/button.tsx";
import { Card, CardContent, CardHeader } from "../components/ui/card.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { IconBadge } from "../components/ui/icon-badge.tsx";
import { Input } from "../components/ui/input.tsx";
import { PageHeader } from "../components/ui/page-header.tsx";
import { SectionLabel } from "../components/ui/section-label.tsx";
import { SelectField } from "../components/ui/select-field.tsx";
import { useIssues } from "../lib/issues.ts";
import { useLinkTargets, useMeta } from "../lib/queries.ts";
import { useTasks } from "../lib/tasks.ts";

const StageFilterSchema = z.enum(["active", "actionable", "evaluating", "done", "archived", "all"]);

type StageFilter = z.infer<typeof StageFilterSchema>;

const IssuesSearchSchema = z.object({
  project: z.string().optional(),
  type: IssueTypeSchema.optional(),
  status: IssueStatusSchema.optional(),
  priority: IssuePrioritySchema.optional(),
  stage: StageFilterSchema.optional(),
  q: z.string().optional(),
});

export const Route = createFileRoute("/issues")({
  component: IssuesPage,
  validateSearch: IssuesSearchSchema,
});

const STAGE_TABS: Array<{ value: StageFilter; label: string }> = [
  { value: "active", label: "Active" },
  { value: "actionable", label: "Actionable" },
  { value: "evaluating", label: "To evaluate" },
  { value: "done", label: "Done" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

function IssuesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const issuesQuery = useIssues();
  const meta = useMeta();
  const linkTargets = useLinkTargets();
  const tasks = useTasks();

  const quickAdd = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key !== "n" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.defaultPrevented ||
        typing(event.target)
      )
        return;
      event.preventDefault();
      quickAdd.current?.focus();
    };

    window.addEventListener("keydown", keydown);

    return () => window.removeEventListener("keydown", keydown);
  }, []);

  const stage: StageFilter = search.stage ?? "active";
  const projectFilter = search.project ?? "";
  const typeFilter = search.type ?? "";
  const statusFilter = search.status ?? "";
  const priorityFilter = search.priority ?? "";
  const textQuery = search.q ?? "";
  const today = meta.data?.today ?? new Date().toLocaleDateString("en-CA");

  const all = useMemo(() => issuesQuery.data ?? [], [issuesQuery.data]);

  const projectOptions = useMemo(
    () => buildProjectOptions(meta.data, linkTargets.data, issuesQuery.data),
    [meta.data, linkTargets.data, issuesQuery.data],
  );

  const taskMap = useMemo(
    () => new Map((tasks.data ?? []).map((entry) => [entry.id, entry])),
    [tasks.data],
  );

  function updateSearch(patch: Partial<z.infer<typeof IssuesSearchSchema>>) {
    void navigate({
      replace: true,
      search: (prev) => {
        const next = { ...prev, ...patch };

        return {
          project: next.project || undefined,
          type: next.type || undefined,
          status: next.status || undefined,
          priority: next.priority || undefined,
          stage: next.stage && next.stage !== "active" ? next.stage : undefined,
          q: next.q || undefined,
        };
      },
    });
  }

  const activeAll = all.filter((entry) => !entry.archived && entry.status !== "done");
  const actionableAll = activeAll.filter((entry) => issueStage(entry.status) === "actionable");
  const evaluatingAll = activeAll.filter((entry) => issueStage(entry.status) === "evaluating");

  const bySecondaryFilters = all.filter((entry) => {
    if (projectFilter && entry.projectPath !== projectFilter) return false;

    if (typeFilter && entry.type !== typeFilter) return false;

    if (statusFilter && entry.status !== statusFilter) return false;

    if (priorityFilter && entry.priority !== priorityFilter) return false;

    if (textQuery.trim()) {
      const needle = textQuery.trim().toLowerCase();
      const haystack = `${entry.title} ${entry.description} ${entry.projectTitle}`.toLowerCase();

      if (!haystack.includes(needle)) return false;
    }

    return true;
  });

  const stageCounts: Record<StageFilter, number> = {
    active: bySecondaryFilters.filter((entry) => !entry.archived && entry.status !== "done").length,
    actionable: bySecondaryFilters.filter(
      (entry) => !entry.archived && issueStage(entry.status) === "actionable",
    ).length,
    evaluating: bySecondaryFilters.filter(
      (entry) => !entry.archived && issueStage(entry.status) === "evaluating",
    ).length,
    done: bySecondaryFilters.filter((entry) => !entry.archived && entry.status === "done").length,
    archived: bySecondaryFilters.filter((entry) => entry.archived).length,
    all: bySecondaryFilters.length,
  };

  const visible = sortIssues(
    bySecondaryFilters.filter((entry) => {
      if (stage === "active") return !entry.archived && entry.status !== "done";

      if (stage === "actionable")
        return !entry.archived && issueStage(entry.status) === "actionable";

      if (stage === "evaluating")
        return !entry.archived && issueStage(entry.status) === "evaluating";

      if (stage === "done") return !entry.archived && entry.status === "done";

      if (stage === "archived") return entry.archived;

      return true;
    }),
  );

  const actionableVisible = visible.filter((entry) => issueStage(entry.status) === "actionable");
  const evaluatingVisible = visible.filter((entry) => issueStage(entry.status) === "evaluating");

  const hasFilters = Boolean(
    projectFilter || typeFilter || statusFilter || priorityFilter || textQuery.trim(),
  );

  function renderList(entries: ProjectIssue[]) {
    return (
      <ul data-issue-list>
        {entries.map((entry) => (
          <IssueRow
            key={entry.id}
            issue={entry}
            today={today}
            showProject
            linkedTask={entry.taskId ? taskMap.get(entry.taskId) : undefined}
          />
        ))}
      </ul>
    );
  }

  return (
    <div data-issues-page className="page-content">
      <div data-issues-intro>
        <SectionLabel>Project backlog &amp; ideas</SectionLabel>
        <PageHeader
          title="Issues"
          count={activeAll.length}
          description={
            activeAll.length > 0 ? (
              <span data-issues-summary>
                <span data-tone="actionable">{actionableAll.length} actionable</span>
                <span data-tone="evaluating">{evaluatingAll.length} to evaluate</span>
              </span>
            ) : (
              <>
                Ideas, improvements and bugs across your vault,{" "}
                <span className="text-foreground">ready for you and your agents.</span>
              </>
            )
          }
        >
          <IssueDialog projectPath={projectFilter || undefined} projectOptions={projectOptions} />
        </PageHeader>
      </div>

      <Card>
        <CardHeader>
          <div data-issues-section-header>
            <div data-issues-section-title>
              <IconBadge icon={CircleDot} tone="muted" />
              <h2 className="text-lg font-medium">
                {projectFilter
                  ? (projectOptions.find((entry) => entry.value === projectFilter)?.label ??
                    "Project issues")
                  : "All project issues"}
              </h2>
            </div>
            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  updateSearch({
                    project: undefined,
                    type: undefined,
                    status: undefined,
                    priority: undefined,
                    q: undefined,
                  })
                }
              >
                <RotateCcw aria-hidden="true" />
                Clear filters
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-6">
            <IssueQuickAdd
              projectOptions={projectOptions}
              defaultProjectPath={projectFilter || undefined}
              inputRef={quickAdd}
              shortcut="N"
              placeholder="Capture an idea, proposal, feature, improvement or bug…"
            />

            <div className="space-y-3">
              <div data-issues-scope-bar role="group" aria-label="Filter issues by stage">
                {STAGE_TABS.map((tab) => (
                  <Button
                    key={tab.value}
                    type="button"
                    variant={stage === tab.value ? "secondary" : "ghost"}
                    size="sm"
                    aria-pressed={stage === tab.value}
                    onClick={() => updateSearch({ stage: tab.value })}
                  >
                    {tab.label}
                    <span data-issues-scope-count aria-hidden="true">
                      {stageCounts[tab.value]}
                    </span>
                  </Button>
                ))}
              </div>

              <div data-issues-filters>
                <Input
                  type="search"
                  aria-label="Search issues"
                  placeholder="Search title, description or project…"
                  value={textQuery}
                  onChange={(event) => updateSearch({ q: event.target.value })}
                />

                <SelectField
                  label="Filter by project"
                  value={projectFilter}
                  options={[{ value: "", label: "All projects" }, ...projectOptions]}
                  onChange={(value) => updateSearch({ project: value || undefined })}
                />

                <SelectField
                  label="Filter by type"
                  value={typeFilter}
                  options={[
                    { value: "", label: "All types" },
                    ...ISSUE_TYPES.map((value) => ({
                      value,
                      label: ISSUE_TYPE_META[value].label,
                    })),
                  ]}
                  onChange={(value) => {
                    const parsed = IssueTypeSchema.safeParse(value);
                    updateSearch({ type: parsed.success ? parsed.data : undefined });
                  }}
                />

                <SelectField
                  label="Filter by status"
                  value={statusFilter}
                  options={[
                    { value: "", label: "All statuses" },
                    ...ISSUE_STATUSES.map((value) => ({
                      value,
                      label: ISSUE_STATUS_META[value].label,
                    })),
                  ]}
                  onChange={(value) => {
                    const parsed = IssueStatusSchema.safeParse(value);
                    updateSearch({ status: parsed.success ? parsed.data : undefined });
                  }}
                />

                <SelectField
                  label="Filter by priority"
                  value={priorityFilter}
                  options={[
                    { value: "", label: "All priorities" },
                    ...ISSUE_PRIORITIES.map((value) => ({
                      value,
                      label: ISSUE_PRIORITY_META[value].label,
                    })),
                  ]}
                  onChange={(value) => {
                    const parsed = IssuePrioritySchema.safeParse(value);
                    updateSearch({ priority: parsed.success ? parsed.data : undefined });
                  }}
                />
              </div>
            </div>

            <ReadState
              pending={issuesQuery.isPending}
              error={issuesQuery.error}
              retry={() => void issuesQuery.refetch()}
            />

            {!issuesQuery.isPending && !issuesQuery.isError && (
              <>
                {visible.length === 0 ? (
                  <EmptyState
                    icon={hasFilters ? Search : CircleDot}
                    title={
                      hasFilters
                        ? "No matching issues"
                        : stage === "archived"
                          ? "No archived issues"
                          : stage === "done"
                            ? "No completed issues yet"
                            : stage === "evaluating"
                              ? "No ideas waiting to be evaluated"
                              : "No internal issues yet"
                    }
                    description={
                      hasFilters
                        ? "Try adjusting or clearing your search and filters."
                        : "Capture your first project idea, improvement, feature or bug above."
                    }
                    action={
                      hasFilters ? (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() =>
                            updateSearch({
                              project: undefined,
                              type: undefined,
                              status: undefined,
                              priority: undefined,
                              q: undefined,
                            })
                          }
                        >
                          Clear filters
                        </Button>
                      ) : undefined
                    }
                  />
                ) : stage === "active" && !statusFilter ? (
                  <div data-issue-groups>
                    {actionableVisible.length > 0 && (
                      <div data-issue-group>
                        <div data-issue-group-header>
                          <span data-issue-group-dot data-stage="actionable" aria-hidden="true" />
                          <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                            Actionable work
                          </h3>
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {actionableVisible.length}
                          </span>
                        </div>
                        {renderList(actionableVisible)}
                      </div>
                    )}

                    {evaluatingVisible.length > 0 && (
                      <div data-issue-group>
                        <div data-issue-group-header>
                          <span data-issue-group-dot data-stage="evaluating" aria-hidden="true" />
                          <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                            Ideas to evaluate
                          </h3>
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {evaluatingVisible.length}
                          </span>
                        </div>
                        {renderList(evaluatingVisible)}
                      </div>
                    )}
                  </div>
                ) : (
                  renderList(visible)
                )}
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
