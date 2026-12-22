import {
  formatTeamLabel,
  isSelfAssignedDelegation,
  type DelegationItem,
  type PersonWorkload,
} from "@brain/shared";
import { ArrowUpRight, Calendar, ChevronRight, Info, Users } from "lucide-react";

import { Button } from "../ui/button.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { PersonRefBadge } from "./delegation-detail.tsx";
import { DELEGATION_STATUS_META, formatDelegationDue, personRefLabel } from "./delegation-meta.ts";

const MAX_DEADLINE_PREVIEW = 3;

function WorkloadItemRow({
  delegation,
  today,
  roleLabel,
  personLabel,
  onSelect,
}: {
  delegation: DelegationItem;
  today: string;
  roleLabel: "led by" | "with help from";
  personLabel: string;
  onSelect: (delegation: DelegationItem) => void;
}) {
  const statusMeta = DELEGATION_STATUS_META[delegation.status];
  const StatusIcon = statusMeta.icon;
  const due = formatDelegationDue(delegation, today);

  return (
    <li data-workload-item data-status={delegation.status} data-urgency={due?.urgency ?? "none"}>
      <button
        type="button"
        data-workload-item-btn
        aria-label={`Open delegation ${delegation.title} ${roleLabel} ${personLabel}`}
        onClick={() => onSelect(delegation)}
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0 flex-1 text-sm font-medium leading-snug text-foreground">
              {delegation.title}
            </span>
            <ChevronRight
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
            />
          </div>

          <div data-delegation-meta>
            <span data-delegation-pill data-team={delegation.team}>
              {formatTeamLabel(delegation.team)}
            </span>

            <span
              data-delegation-pill
              data-status={delegation.status}
              data-tip={statusMeta.description}
            >
              <StatusIcon aria-hidden="true" />
              {statusMeta.label}
            </span>

            {due && (
              <span data-delegation-pill data-urgency={due.urgency} data-tip={`Due ${due.iso}`}>
                <Calendar aria-hidden="true" />
                {due.urgencyLabel ? `${due.urgencyLabel} · ${due.dateLabel}` : due.dateLabel}
              </span>
            )}

            {delegation.assignedBy && isSelfAssignedDelegation(delegation) && (
              <span data-delegation-self-assigned>Self-assigned</span>
            )}
          </div>
        </div>
      </button>
    </li>
  );
}

export function PersonWorkloadView({
  workloads,
  today,
  activeTeam,
  hasFilters,
  onSelectDelegation,
  onFilterPerson,
  onResetFilters,
}: {
  workloads: readonly PersonWorkload[];
  today: string;
  activeTeam: string;
  hasFilters: boolean;
  onSelectDelegation: (delegation: DelegationItem) => void;
  onFilterPerson: (personKey: string) => void;
  onResetFilters: () => void;
}) {
  if (workloads.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title={hasFilters ? "Nobody matches these filters" : "No open delegations recorded"}
        description={
          hasFilters
            ? "Change or clear the filters."
            : "Open delegations show up here by person, across every team."
        }
        action={
          hasFilters ? (
            <Button type="button" variant="outline" onClick={onResetFilters}>
              Clear filters
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div data-workload-view className="space-y-4">
      <div data-workload-note role="note">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1">
          {activeTeam && (
            <>
              People working with <strong>{formatTeamLabel(activeTeam)}</strong>.{" "}
            </>
          )}
          Open delegations across all teams, in alphabetical order. Teams may have work that is not
          recorded here.
        </p>
      </div>

      <ul data-workload-grid aria-label="By person">
        {workloads.map((entry) => {
          const personLabel = personRefLabel(entry.person);
          const previewDeadlines = entry.upcomingDeadlines.slice(0, MAX_DEADLINE_PREVIEW);
          const extraDeadlines = entry.upcomingDeadlines.length - previewDeadlines.length;

          return (
            <li key={entry.key} data-workload-card data-person-key={entry.key}>
              <div data-workload-card-header>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-foreground">
                      <PersonRefBadge person={entry.person} />
                    </span>
                    {entry.teams.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1" aria-label="Active teams">
                        {entry.teams.map((team) => (
                          <span key={team} data-delegation-pill data-team={team}>
                            {formatTeamLabel(team)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {entry.openItems.length > 0 && (
                    <div data-workload-status-summary>
                      {entry.inProgressCount > 0 && (
                        <span data-delegation-pill data-status="in_progress">
                          {entry.inProgressCount} in progress
                        </span>
                      )}
                      {entry.waitingCount > 0 && (
                        <span data-delegation-pill data-status="waiting">
                          {entry.waitingCount} waiting
                        </span>
                      )}
                      {entry.plannedCount > 0 && (
                        <span data-delegation-pill data-status="planned">
                          {entry.plannedCount} planned
                        </span>
                      )}
                      <span className="text-xs tabular-nums text-muted-foreground">
                        Leads {entry.leadingOpen.length} · Contributes{" "}
                        {entry.contributingOpen.length}
                      </span>
                    </div>
                  )}
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Show the delegations of ${personLabel}`}
                  onClick={() => onFilterPerson(entry.key)}
                >
                  List
                  <ArrowUpRight aria-hidden="true" />
                </Button>
              </div>

              {entry.openItems.length === 0 ? (
                <p data-workload-empty>No open delegations recorded</p>
              ) : (
                <div className="space-y-4">
                  {previewDeadlines.length > 0 && (
                    <div data-workload-deadlines aria-label={`Next due dates of ${personLabel}`}>
                      <span className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                        Next due dates
                      </span>
                      <ul className="space-y-1">
                        {previewDeadlines.map((item) => {
                          const due = formatDelegationDue(item, today);

                          if (!due) return null;

                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                data-workload-deadline-btn
                                onClick={() => onSelectDelegation(item)}
                              >
                                <span
                                  data-delegation-pill
                                  data-urgency={due.urgency}
                                  data-tip={`Due ${due.iso}`}
                                >
                                  <Calendar aria-hidden="true" />
                                  {due.urgencyLabel
                                    ? `${due.urgencyLabel} · ${due.dateLabel}`
                                    : due.dateLabel}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                                  {item.title}
                                </span>
                                <span className="shrink-0 text-xs text-muted-foreground">
                                  {formatTeamLabel(item.team)}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {extraDeadlines > 0 && (
                        <p className="text-xs text-muted-foreground">
                          +{extraDeadlines}{" "}
                          {extraDeadlines === 1 ? "more due date" : "more due dates"}
                        </p>
                      )}
                    </div>
                  )}

                  <div data-workload-roles>
                    <div data-workload-role="leading" aria-label={`Leads · ${personLabel}`}>
                      <div data-delegation-group-header>
                        <span data-delegation-group-dot data-tone="open" aria-hidden="true" />
                        <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                          Leads
                        </h3>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {entry.leadingOpen.length}
                        </span>
                      </div>
                      {entry.leadingOpen.length > 0 ? (
                        <ul data-workload-item-list>
                          {entry.leadingOpen.map((item) => (
                            <WorkloadItemRow
                              key={item.id}
                              delegation={item}
                              today={today}
                              roleLabel="led by"
                              personLabel={personLabel}
                              onSelect={onSelectDelegation}
                            />
                          ))}
                        </ul>
                      ) : (
                        <p className="px-1 text-xs text-muted-foreground">
                          Not leading anything open.
                        </p>
                      )}
                    </div>

                    <div
                      data-workload-role="contributing"
                      aria-label={`Contributes · ${personLabel}`}
                    >
                      <div data-delegation-group-header>
                        <span data-delegation-group-dot data-tone="history" aria-hidden="true" />
                        <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                          Contributes
                        </h3>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {entry.contributingOpen.length}
                        </span>
                      </div>
                      {entry.contributingOpen.length > 0 ? (
                        <ul data-workload-item-list>
                          {entry.contributingOpen.map((item) => (
                            <WorkloadItemRow
                              key={item.id}
                              delegation={item}
                              today={today}
                              roleLabel="with help from"
                              personLabel={personLabel}
                              onSelect={onSelectDelegation}
                            />
                          ))}
                        </ul>
                      ) : (
                        <p className="px-1 text-xs text-muted-foreground">
                          Not contributing to anything open.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
