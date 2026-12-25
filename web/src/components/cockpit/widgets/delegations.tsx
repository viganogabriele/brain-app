import { isDelegationOpen, sortDelegations, type DelegationItem } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { ClipboardCheck, Lock } from "lucide-react";

import { usePrivateMode } from "../../../lib/private-mode.tsx";
import { useDelegations } from "../../../lib/queries.ts";
import { cn } from "../../../lib/utils.ts";
import {
  DELEGATION_STATUS_META,
  formatDelegationDue,
  personRefLabel,
} from "../../delegations/delegation-meta.ts";
import { WidgetEmpty, WidgetLoading, queryState } from "./parts.tsx";
import { num, str, type WidgetProps } from "./types.ts";

function DelegationLine({ item, today }: { item: DelegationItem; today: string }) {
  const status = DELEGATION_STATUS_META[item.status];
  const due = formatDelegationDue(item, today);

  return (
    <li>
      <Link
        to="/delegations"
        search={{ id: item.id }}
        className="flex min-h-11 items-center gap-3 rounded-2xl px-3 py-2 transition-colors hover:bg-raised"
      >
        <status.icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm text-foreground">{item.title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {status.label}
            {" · "}
            {[item.lead, ...item.contributors].map(personRefLabel).join(", ")}
          </span>
        </span>
        {due && (
          <span
            className={cn(
              "shrink-0 text-xs tabular-nums text-muted-foreground",
              due.urgency === "overdue" && "text-destructive",
              (due.urgency === "due_today" || due.urgency === "due_soon") && "text-warning",
            )}
            data-tip={`Due ${due.dateLabel}`}
          >
            {due.urgencyLabel ?? due.dateLabel}
          </span>
        )}
      </Link>
    </li>
  );
}

/** Open delegations, the most urgent first. The register is often private, so it can be hidden. */
export function DelegationsWidget({ options, meta }: WidgetProps) {
  const register = useDelegations();
  const { isPrivate, setPrivate } = usePrivateMode();
  const state = queryState(register, <WidgetLoading rows={4} />);

  if (state || !register.data) return state;

  if (!register.data.found) {
    return isPrivate ? (
      <WidgetEmpty icon={<ClipboardCheck className="size-5" />}>
        No delegation register in this vault yet.
      </WidgetEmpty>
    ) : (
      <WidgetEmpty
        icon={<Lock className="size-5" />}
        action={
          <button type="button" className="widget-pill" onClick={() => setPrivate(true)}>
            Show private
          </button>
        }
      >
        No delegation register to show. It may be private.
      </WidgetEmpty>
    );
  }

  const team = str(options.team).trim().toLowerCase();

  const open = register.data.items.filter(
    (item) => isDelegationOpen(item.status) && (!team || item.team === team),
  );

  if (open.length === 0) {
    return (
      <WidgetEmpty icon={<ClipboardCheck className="size-5" />}>No open delegations.</WidgetEmpty>
    );
  }

  const shown = sortDelegations(open, meta.today).slice(0, num(options.limit, 6));
  const more = open.length - shown.length;

  return (
    <>
      <ul className="-mx-3 flex flex-col">
        {shown.map((item) => (
          <DelegationLine key={item.id} item={item} today={meta.today} />
        ))}
      </ul>
      {more > 0 && (
        <Link
          to="/delegations"
          search={team ? { team } : {}}
          className="mt-1 inline-block text-xs text-muted-foreground hover:text-foreground"
        >
          {more} more
        </Link>
      )}
    </>
  );
}
