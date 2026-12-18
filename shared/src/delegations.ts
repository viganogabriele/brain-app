import { z } from "zod";

import { daysBetween, parseVaultDate } from "./dates.ts";
import { linkKey } from "./wikilinks.ts";

export const DELEGATION_STATUSES = [
  "planned",
  "in_progress",
  "waiting",
  "done",
  "cancelled",
] as const;

export const DelegationStatusSchema = z.enum(DELEGATION_STATUSES);

export type DelegationStatus = z.infer<typeof DelegationStatusSchema>;

export const OPEN_DELEGATION_STATUSES = ["planned", "in_progress", "waiting"] as const;
export const CLOSED_DELEGATION_STATUSES = ["done", "cancelled"] as const;

export function isDelegationOpen(status: DelegationStatus): boolean {
  return status === "planned" || status === "in_progress" || status === "waiting";
}

export const DelegationPersonRefSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("self"),
    raw: z.string(),
  }),
  z.object({
    kind: z.literal("person"),
    raw: z.string(),
    target: z.string(),
    slug: z.string(),
    label: z.string(),
    path: z.string().nullable(),
    resolved: z.boolean(),
  }),
]);

export type DelegationPersonRef = z.infer<typeof DelegationPersonRefSchema>;

export const DelegationResultLinkSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("url"),
    raw: z.string(),
    url: z.string(),
    label: z.string(),
  }),
  z.object({
    kind: z.literal("item"),
    raw: z.string(),
    target: z.string(),
    path: z.string().nullable(),
    label: z.string(),
    resolved: z.boolean(),
  }),
  z.object({
    kind: z.literal("text"),
    raw: z.string(),
    label: z.string(),
  }),
]);

export type DelegationResultLink = z.infer<typeof DelegationResultLinkSchema>;

export const DelegationInlineLinkSchema = z.object({
  target: z.string(),
  path: z.string(),
  title: z.string(),
});

export type DelegationInlineLink = z.infer<typeof DelegationInlineLinkSchema>;

export const DelegationItemSchema = z.object({
  id: z.string().min(1),
  team: z.string().min(1),
  title: z.string().min(1),
  lead: DelegationPersonRefSchema,
  contributors: z.array(DelegationPersonRefSchema),
  assignedBy: DelegationPersonRefSchema.nullable().default(null),
  status: DelegationStatusSchema,
  due: z.iso.date().nullable(),
  nextStep: z.string().nullable(),
  result: z.string().nullable(),
  resultLink: DelegationResultLinkSchema.nullable(),
  sourcePath: z.string().min(1),
  line: z.number().int().positive(),
  private: z.boolean(),
  links: z.array(DelegationInlineLinkSchema),
});

export type DelegationItem = z.infer<typeof DelegationItemSchema>;

export const DelegationWarningCodeSchema = z.enum([
  "malformed-row",
  "invalid-status",
  "invalid-due",
  "invalid-lead",
  "invalid-assigned-by",
  "duplicate-id",
  "unresolved-person",
  "missing-table",
]);

export type DelegationWarningCode = z.infer<typeof DelegationWarningCodeSchema>;

export const DelegationWarningSchema = z.object({
  sourcePath: z.string().min(1),
  line: z.number().int().positive().nullable(),
  code: DelegationWarningCodeSchema,
  message: z.string().min(1),
  rowId: z.string().nullable(),
});

export type DelegationWarning = z.infer<typeof DelegationWarningSchema>;

export const DelegationRegisterSchema = z.object({
  found: z.boolean(),
  sources: z.array(z.string()),
  items: z.array(DelegationItemSchema),
  warnings: z.array(DelegationWarningSchema),
});

export type DelegationRegister = z.infer<typeof DelegationRegisterSchema>;

export type DelegationUrgency = "overdue" | "due_today" | "due_soon" | "upcoming" | "none";

export interface DelegationDueInfo {
  urgency: DelegationUrgency;
  daysUntilDue: number | null;
}

export const DEFAULT_DELEGATION_SOON_DAYS = 7;

/**
 * Computes deadline urgency for display without ever changing the item's status.
 * Closed items (`done`, `cancelled`) never trigger overdue/soon urgency.
 */
export function delegationUrgency(
  item: Pick<DelegationItem, "status" | "due">,
  today: string,
  soonDays = DEFAULT_DELEGATION_SOON_DAYS,
): DelegationDueInfo {
  if (!item.due || !isDelegationOpen(item.status)) {
    return { urgency: "none", daysUntilDue: null };
  }

  const parsedDue = parseVaultDate(item.due);
  const parsedToday = parseVaultDate(today);

  if (!parsedDue || parsedDue.day === null || !parsedToday || parsedToday.day === null) {
    return { urgency: "none", daysUntilDue: null };
  }

  const diff = daysBetween(today, item.due);

  if (diff < 0) return { urgency: "overdue", daysUntilDue: diff };

  if (diff === 0) return { urgency: "due_today", daysUntilDue: 0 };

  if (diff <= soonDays) return { urgency: "due_soon", daysUntilDue: diff };

  return { urgency: "upcoming", daysUntilDue: diff };
}

export function isDelegationUrgent(urgency: DelegationUrgency): boolean {
  return urgency === "overdue" || urgency === "due_today" || urgency === "due_soon";
}

/** Stable filter key for a lead or contributor reference (including `self` and unresolved links). */
export function delegationPersonKey(ref: DelegationPersonRef): string {
  if (ref.kind === "self") return "self";

  if (ref.path) return `path:${ref.path}`;

  return `unresolved:${linkKey(ref.target)}`;
}

export function isRedactedPersonRef(ref: DelegationPersonRef): boolean {
  return ref.kind === "person" && !ref.resolved && ref.raw.trim() === "…";
}

/** True when the lead explicitly took on the assignment autonomously (`assignedBy` === `lead`). */
export function isSelfAssignedDelegation(
  item: Pick<DelegationItem, "lead" | "assignedBy">,
): boolean {
  return (
    item.assignedBy !== null &&
    delegationPersonKey(item.assignedBy) === delegationPersonKey(item.lead)
  );
}

export function delegationInvolvesPerson(item: DelegationItem, personKey: string): boolean {
  if (delegationPersonKey(item.lead) === personKey) return true;

  return item.contributors.some((contributor) => delegationPersonKey(contributor) === personKey);
}

export interface PersonDelegationGroups {
  leading: DelegationItem[];
  contributing: DelegationItem[];
  assigned: DelegationItem[];
}

export function delegationsForItemPath(
  items: readonly DelegationItem[],
  itemPath: string,
): PersonDelegationGroups {
  const leading: DelegationItem[] = [];
  const contributing: DelegationItem[] = [];
  const assigned: DelegationItem[] = [];

  for (const item of items) {
    if (item.lead.kind === "person" && item.lead.path === itemPath) leading.push(item);

    if (item.contributors.some((entry) => entry.kind === "person" && entry.path === itemPath)) {
      contributing.push(item);
    }

    if (
      item.assignedBy?.kind === "person" &&
      item.assignedBy.path === itemPath &&
      !isSelfAssignedDelegation(item)
    ) {
      assigned.push(item);
    }
  }

  return { leading, contributing, assigned };
}

export interface PersonWorkload {
  key: string;
  person: DelegationPersonRef;
  leadingOpen: DelegationItem[];
  contributingOpen: DelegationItem[];
  openItems: DelegationItem[];
  teams: string[];
  plannedCount: number;
  inProgressCount: number;
  waitingCount: number;
  overdueCount: number;
  soonCount: number;
  upcomingDeadlines: DelegationItem[];
  nextDue: DelegationItem | null;
}

export interface PersonWorkloadOptions {
  /** When set, includes only members appearing in this team while still showing their open load across all teams. */
  team?: string;
}

function personDisplaySortLabel(ref: DelegationPersonRef): string {
  return ref.kind === "self" ? "self" : ref.label;
}

/**
 * Aggregates open workload per person across all teams in alphabetical order (never ranked by load).
 * People known from historical or assigner-only rows are preserved with empty open lists so the UI
 * can show "Nessun incarico aperto registrato" rather than inferring availability.
 */
export function buildPersonWorkloads(
  items: readonly DelegationItem[],
  today: string,
  options: PersonWorkloadOptions = {},
): PersonWorkload[] {
  const peopleByKey = new Map<string, DelegationPersonRef>();
  const teamKeys = options.team ? new Set<string>() : null;

  const register = (ref: DelegationPersonRef, inSelectedTeam: boolean) => {
    if (isRedactedPersonRef(ref)) return;

    const key = delegationPersonKey(ref);
    const existing = peopleByKey.get(key);

    if (
      !existing ||
      (existing.kind === "person" && !existing.resolved && ref.kind === "person" && ref.resolved)
    ) {
      peopleByKey.set(key, ref);
    }

    if (teamKeys && inSelectedTeam) teamKeys.add(key);
  };

  for (const item of items) {
    const inSelectedTeam = options.team ? item.team === options.team : true;

    register(item.lead, inSelectedTeam);

    for (const contributor of item.contributors) register(contributor, inSelectedTeam);

    if (item.assignedBy) register(item.assignedBy, inSelectedTeam);
  }

  const keys = teamKeys ? [...teamKeys] : [...peopleByKey.keys()];
  const workloads: PersonWorkload[] = [];

  for (const key of keys) {
    const person = peopleByKey.get(key);

    if (!person) continue;

    const leadingRaw: DelegationItem[] = [];
    const contributingRaw: DelegationItem[] = [];
    const openById = new Map<string, DelegationItem>();

    for (const item of items) {
      if (!isDelegationOpen(item.status)) continue;

      const leads = delegationPersonKey(item.lead) === key;

      const contributes = item.contributors.some(
        (contributor) => delegationPersonKey(contributor) === key,
      );

      if (leads) {
        leadingRaw.push(item);
        openById.set(item.id, item);
      }

      if (contributes) {
        contributingRaw.push(item);
        openById.set(item.id, item);
      }
    }

    const leadingOpen = sortDelegations(leadingRaw, today);
    const contributingOpen = sortDelegations(contributingRaw, today);
    const openItems = sortDelegations([...openById.values()], today);

    const teams = [...new Set(openItems.map((entry) => entry.team))].toSorted((left, right) =>
      formatTeamLabel(left).localeCompare(formatTeamLabel(right), "it"),
    );

    let plannedCount = 0;
    let inProgressCount = 0;
    let waitingCount = 0;
    let overdueCount = 0;
    let soonCount = 0;

    for (const entry of openItems) {
      if (entry.status === "planned") plannedCount += 1;
      else if (entry.status === "in_progress") inProgressCount += 1;
      else if (entry.status === "waiting") waitingCount += 1;

      const urgency = delegationUrgency(entry, today).urgency;

      if (urgency === "overdue") overdueCount += 1;
      else if (urgency === "due_today" || urgency === "due_soon") soonCount += 1;
    }

    const upcomingDeadlines = openItems
      .filter((entry) => entry.due !== null)
      .toSorted(
        (left, right) =>
          (left.due ?? "").localeCompare(right.due ?? "") ||
          left.title.localeCompare(right.title, "it") ||
          left.id.localeCompare(right.id),
      );

    workloads.push({
      key,
      person,
      leadingOpen,
      contributingOpen,
      openItems,
      teams,
      plannedCount,
      inProgressCount,
      waitingCount,
      overdueCount,
      soonCount,
      upcomingDeadlines,
      nextDue: upcomingDeadlines[0] ?? null,
    });
  }

  return workloads.toSorted((left, right) => {
    const leftSelf = left.person.kind === "self";
    const rightSelf = right.person.kind === "self";

    if (leftSelf !== rightSelf) return leftSelf ? -1 : 1;

    const leftResolved = left.person.kind === "self" || left.person.resolved;
    const rightResolved = right.person.kind === "self" || right.person.resolved;

    if (leftResolved !== rightResolved) return leftResolved ? -1 : 1;

    return personDisplaySortLabel(left.person).localeCompare(
      personDisplaySortLabel(right.person),
      "it",
    );
  });
}

/** Formats any lowercase team slug cleanly without hardcoding a closed list of teams. */
export function formatTeamLabel(slug: string): string {
  const cleaned = slug.trim();

  if (!cleaned) return cleaned;

  if (/^[a-z]{1,2}$/i.test(cleaned)) return cleaned.toUpperCase();

  return cleaned
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) =>
      word.length <= 2 && /^[a-z]+$/i.test(word)
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(" ");
}

const URGENCY_RANK: Record<DelegationUrgency, number> = {
  overdue: 0,
  due_today: 1,
  due_soon: 2,
  upcoming: 3,
  none: 4,
};

const STATUS_RANK: Record<DelegationStatus, number> = {
  in_progress: 0,
  waiting: 1,
  planned: 2,
  done: 3,
  cancelled: 4,
};

export function sortDelegations(items: readonly DelegationItem[], today: string): DelegationItem[] {
  return items.toSorted((left, right) => {
    const leftOpen = isDelegationOpen(left.status);
    const rightOpen = isDelegationOpen(right.status);

    if (leftOpen !== rightOpen) return leftOpen ? -1 : 1;

    if (leftOpen && rightOpen) {
      const leftDue = delegationUrgency(left, today);
      const rightDue = delegationUrgency(right, today);
      const urgencyDiff = URGENCY_RANK[leftDue.urgency] - URGENCY_RANK[rightDue.urgency];

      if (urgencyDiff !== 0) return urgencyDiff;

      if (left.due && right.due && left.due !== right.due) {
        return left.due.localeCompare(right.due);
      }

      if (left.due && !right.due) return -1;

      if (!left.due && right.due) return 1;

      const statusDiff = STATUS_RANK[left.status] - STATUS_RANK[right.status];

      if (statusDiff !== 0) return statusDiff;
    } else {
      const statusDiff = STATUS_RANK[left.status] - STATUS_RANK[right.status];

      if (statusDiff !== 0) return statusDiff;

      if (left.due && right.due && left.due !== right.due) {
        return right.due.localeCompare(left.due);
      }
    }

    return (
      left.team.localeCompare(right.team) ||
      left.title.localeCompare(right.title) ||
      left.id.localeCompare(right.id)
    );
  });
}
