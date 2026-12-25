import type { AgendaEntry } from "@brain/shared";

/** How far back the agenda looks for dates that passed. */
export const OVERDUE_DAYS = 365;

interface AgendaChoice {
  today: string;
  limit: number;
  /** Collections shown ahead; empty for all of them. */
  only: string[];
  /** Collections whose past dates still wait for something, such as a deadline that was missed. */
  overdue: string[];
}

/**
 * What the agenda shows: the dates that passed, then the days ahead. What is late takes at most half of
 * the lines while there is something ahead to show, the latest misses first to stay.
 */
export function agendaGroups(
  entries: readonly AgendaEntry[],
  { today, limit, only, overdue }: AgendaChoice,
) {
  const open = entries.filter((entry) => !entry.done);

  const ahead = open.filter(
    (entry) =>
      entry.day >= today && (only.length === 0 || only.includes(entry.item.collection ?? "")),
  );

  const late = open.filter(
    (entry) => entry.day < today && overdue.includes(entry.item.collection ?? ""),
  );

  const room = Math.max(1, Math.floor(limit / 2), limit - ahead.length);
  const lateShown = late.slice(-room);
  const days = new Map<string, AgendaEntry[]>();

  for (const entry of ahead.slice(0, Math.max(0, limit - lateShown.length)))
    days.set(entry.day, [...(days.get(entry.day) ?? []), entry]);

  return { late: lateShown, moreLate: late.length - lateShown.length, days: [...days] };
}
