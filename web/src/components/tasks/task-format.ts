import { addDays, daysBetween, endOfWeek, type TaskPriority } from "@brain/shared";

const weekdayLong = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const weekdayShort = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

const dayMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const dayMonthYear = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const at = (day: string) => new Date(`${day}T12:00:00Z`);

/** "Today", "Tomorrow", "Yesterday", "Friday" (this coming week) or "Fri 4 Dec". */
export function dueText(due: string, today: string): string {
  const days = daysBetween(today, due);

  if (days === 0) return "Today";

  if (days === 1) return "Tomorrow";

  if (days === -1) return "Yesterday";

  if (days > 1 && days < 7) return weekdayLong.format(at(due));

  const date =
    due.slice(0, 4) === today.slice(0, 4) ? dayMonth.format(at(due)) : dayMonthYear.format(at(due));

  return days > 0 && days < 14 ? `${weekdayShort.format(at(due))} ${date}` : date;
}

/** "Fri 4 Dec": the short form a menu shows beside a choice. */
export function shortDay(due: string): string {
  return `${weekdayShort.format(at(due))} ${dayMonth.format(at(due))}`;
}

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  high: "High priority",
  normal: "Normal priority",
  low: "Low priority",
};

/** The quick reschedule choices offered on a row, in order. */
export function rescheduleChoices(today: string): Array<{ label: string; due: string }> {
  const weekend = addDays(endOfWeek(today), -1);
  const nextWeek = addDays(endOfWeek(today), 1);

  return [
    { label: "Today", due: today },
    { label: "Tomorrow", due: addDays(today, 1) },
    ...(daysBetween(today, weekend) > 1 ? [{ label: "This weekend", due: weekend }] : []),
    { label: "Next week", due: nextWeek },
  ];
}
