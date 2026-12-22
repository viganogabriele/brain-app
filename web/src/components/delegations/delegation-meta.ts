import {
  delegationPersonKey,
  delegationUrgency,
  formatTeamLabel,
  isRedactedPersonRef,
  linkKey,
  parseWikilinks,
  type DelegationItem,
  type DelegationPersonRef,
  type DelegationStatus,
  type DelegationUrgency,
} from "@brain/shared";
import { CalendarClock, CheckCircle2, Clock, Timer, XCircle, type LucideIcon } from "lucide-react";

export const DELEGATION_STATUS_META: Record<
  DelegationStatus,
  { label: string; description: string; icon: LucideIcon }
> = {
  planned: {
    label: "Planned",
    description: "A lead was named; not accepted or started yet",
    icon: CalendarClock,
  },
  in_progress: {
    label: "In progress",
    description: "Work has started",
    icon: Timer,
  },
  waiting: {
    label: "Waiting",
    description: "Waiting for an answer or for someone else",
    icon: Clock,
  },
  done: {
    label: "Done",
    description: "Closed with a confirmed result",
    icon: CheckCircle2,
  },
  cancelled: {
    label: "Cancelled",
    description: "Closed without going further",
    icon: XCircle,
  },
};

export interface FormattedDue {
  iso: string;
  dateLabel: string;
  urgency: DelegationUrgency;
  urgencyLabel: string | null;
}

export function formatIsoDate(iso: string): string {
  const time = Date.parse(`${iso}T00:00:00Z`);

  if (Number.isNaN(time)) return iso;

  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(time));
}

export function formatDelegationDue(
  item: Pick<DelegationItem, "status" | "due">,
  today: string,
): FormattedDue | null {
  if (!item.due) return null;

  const { urgency, daysUntilDue } = delegationUrgency(item, today);
  const dateLabel = formatIsoDate(item.due);
  let urgencyLabel: string | null = null;

  if (urgency === "overdue" && daysUntilDue !== null) {
    const overdueDays = Math.abs(daysUntilDue);
    urgencyLabel = overdueDays === 1 ? "Due yesterday" : `${overdueDays} days overdue`;
  } else if (urgency === "due_today") {
    urgencyLabel = "Due today";
  } else if (urgency === "due_soon" && daysUntilDue !== null) {
    urgencyLabel = daysUntilDue === 1 ? "Due tomorrow" : `In ${daysUntilDue} days`;
  }

  return { iso: item.due, dateLabel, urgency, urgencyLabel };
}

export function personRefLabel(ref: DelegationPersonRef): string {
  return ref.kind === "self" ? "You" : ref.label;
}

export interface SelectOption {
  value: string;
  label: string;
}

export function buildTeamOptions(items: readonly DelegationItem[]): SelectOption[] {
  const slugs = new Set<string>();

  for (const item of items) slugs.add(item.team);

  return [...slugs]
    .toSorted((left, right) => formatTeamLabel(left).localeCompare(formatTeamLabel(right)))
    .map((slug) => ({ value: slug, label: formatTeamLabel(slug) }));
}

export function buildPersonOptions(items: readonly DelegationItem[]): SelectOption[] {
  const map = new Map<string, { label: string; isSelf: boolean; resolved: boolean }>();

  const register = (ref: DelegationPersonRef) => {
    if (isRedactedPersonRef(ref)) return;

    const key = delegationPersonKey(ref);

    if (map.has(key)) return;

    if (ref.kind === "self") {
      map.set(key, { label: "You", isSelf: true, resolved: true });
    } else {
      map.set(key, {
        label: ref.resolved ? ref.label : `${ref.label} (no page)`,
        isSelf: false,
        resolved: ref.resolved,
      });
    }
  };

  for (const item of items) {
    register(item.lead);

    for (const contributor of item.contributors) register(contributor);

    if (item.assignedBy) register(item.assignedBy);
  }

  return [...map.entries()]
    .toSorted(([, left], [, right]) => {
      if (left.isSelf !== right.isSelf) return left.isSelf ? -1 : 1;

      if (left.resolved !== right.resolved) return left.resolved ? -1 : 1;

      return left.label.localeCompare(right.label);
    })
    .map(([value, entry]) => ({ value, label: entry.label }));
}

export type InlineTextSegment =
  | { kind: "text"; text: string }
  | { kind: "link"; label: string; path: string | null; target: string };

/** Splits text containing `[[wikilinks]]` into safe plain text and resolved/unresolved link segments. */
export function parseInlineDelegationText(
  text: string,
  links: DelegationItem["links"],
): InlineTextSegment[] {
  const resolvedByKey = new Map(links.map((entry) => [linkKey(entry.target), entry]));
  const parsed = parseWikilinks(text);

  if (parsed.length === 0) return [{ kind: "text", text }];

  const segments: InlineTextSegment[] = [];
  let cursor = 0;

  for (const link of parsed) {
    if (link.index > cursor) {
      segments.push({ kind: "text", text: text.slice(cursor, link.index) });
    }

    const match = resolvedByKey.get(linkKey(link.target));
    segments.push({
      kind: "link",
      label: link.alias ?? match?.title ?? link.target,
      path: match?.path ?? null,
      target: link.target,
    });
    cursor = link.index + link.raw.length;
  }

  if (cursor < text.length) {
    segments.push({ kind: "text", text: text.slice(cursor) });
  }

  return segments;
}
