import {
  formatTeamLabel,
  isDelegationOpen,
  isSelfAssignedDelegation,
  type DelegationItem,
} from "@brain/shared";
import { Calendar, ChevronRight, Link2 } from "lucide-react";

import { DELEGATION_STATUS_META, formatDelegationDue } from "./delegation-meta.ts";
import { InlineDelegationText, PersonRefBadge } from "./delegation-detail.tsx";

export function DelegationRow({
  delegation,
  today,
  onSelect,
  compact = false,
}: {
  delegation: DelegationItem;
  today: string;
  onSelect: (delegation: DelegationItem) => void;
  compact?: boolean;
}) {
  const statusMeta = DELEGATION_STATUS_META[delegation.status];
  const StatusIcon = statusMeta.icon;
  const due = formatDelegationDue(delegation, today);
  const closed = !isDelegationOpen(delegation.status);

  return (
    <li
      data-delegation-row
      data-delegation-id={delegation.id}
      data-status={delegation.status}
      data-urgency={due?.urgency ?? "none"}
      data-closed={closed ? "true" : undefined}
    >
      <div data-delegation-row-top>
        <button
          type="button"
          data-delegation-title-btn
          aria-label={`Open delegation ${delegation.title}`}
          onClick={() => onSelect(delegation)}
        >
          <span className="min-w-0 flex-1">{delegation.title}</span>
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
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

        {delegation.resultLink && (
          <span data-delegation-pill data-tip={delegation.resultLink.label}>
            <Link2 aria-hidden="true" />
            Result link
          </span>
        )}
      </div>

      {!compact && (
        <div data-delegation-people>
          <span data-delegation-person-group>
            <span className="text-muted-foreground">Lead:</span>
            <PersonRefBadge person={delegation.lead} />
          </span>

          {delegation.contributors.length > 0 && (
            <span data-delegation-person-group>
              <span className="text-muted-foreground">With:</span>
              {delegation.contributors.map((person, index) => (
                <span key={`${person.raw}-${index}`} className="inline-flex items-center">
                  <PersonRefBadge person={person} />
                  {index < delegation.contributors.length - 1 && (
                    <span className="text-muted-foreground">,</span>
                  )}
                </span>
              ))}
            </span>
          )}

          {delegation.assignedBy && (
            <span data-delegation-person-group>
              {isSelfAssignedDelegation(delegation) ? (
                <span data-delegation-self-assigned>Self-assigned</span>
              ) : (
                <>
                  <span className="text-muted-foreground">Assigned by:</span>
                  <PersonRefBadge person={delegation.assignedBy} />
                </>
              )}
            </span>
          )}
        </div>
      )}

      {!compact && delegation.nextStep && (
        <p data-delegation-snippet>
          <InlineDelegationText text={delegation.nextStep} links={delegation.links} />
        </p>
      )}

      {delegation.result && (
        <div data-delegation-result-line>
          <span data-delegation-result-label>Result</span>
          <span className="min-w-0 flex-1">
            <InlineDelegationText text={delegation.result} links={delegation.links} />
          </span>
        </div>
      )}
    </li>
  );
}
