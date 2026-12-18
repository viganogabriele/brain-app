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
    label: "Pianificato",
    description: "Referente individuato, non ancora accettato o avviato",
    icon: CalendarClock,
  },
  in_progress: {
    label: "In corso",
    description: "Lavoro avviato e in avanzamento",
    icon: Timer,
  },
  waiting: {
    label: "In attesa",
    description: "In attesa di conferma, risposta o sblocco esterno",
    icon: Clock,
  },
  done: {
    label: "Completato",
    description: "Incarico chiuso con esito confermato",
    icon: CheckCircle2,
  },
  cancelled: {
    label: "Annullato",
    description: "Incarico chiuso senza prosecuzione",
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

  return new Intl.DateTimeFormat("it-IT", {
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
    urgencyLabel = overdueDays === 1 ? "Scaduto ieri" : `Scaduto da ${overdueDays}g`;
  } else if (urgency === "due_today") {
    urgencyLabel = "Scade oggi";
  } else if (urgency === "due_soon" && daysUntilDue !== null) {
    urgencyLabel = daysUntilDue === 1 ? "Scade domani" : `Tra ${daysUntilDue}g`;
  }

  return { iso: item.due, dateLabel, urgency, urgencyLabel };
}

export function personRefLabel(ref: DelegationPersonRef): string {
  return ref.kind === "self" ? "Tu (self)" : ref.label;
}

export interface SelectOption {
  value: string;
  label: string;
}

export function buildTeamOptions(items: readonly DelegationItem[]): SelectOption[] {
  const slugs = new Set<string>();

  for (const item of items) slugs.add(item.team);

  return [...slugs]
    .toSorted((left, right) => formatTeamLabel(left).localeCompare(formatTeamLabel(right), "it"))
    .map((slug) => ({ value: slug, label: formatTeamLabel(slug) }));
}

export function buildPersonOptions(items: readonly DelegationItem[]): SelectOption[] {
  const map = new Map<string, { label: string; isSelf: boolean; resolved: boolean }>();

  const register = (ref: DelegationPersonRef) => {
    if (isRedactedPersonRef(ref)) return;

    const key = delegationPersonKey(ref);

    if (map.has(key)) return;

    if (ref.kind === "self") {
      map.set(key, { label: "Tu (self)", isSelf: true, resolved: true });
    } else {
      map.set(key, {
        label: ref.resolved ? ref.label : `${ref.label} (non risolta)`,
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

      return left.label.localeCompare(right.label, "it");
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
