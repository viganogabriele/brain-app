import { addDays, daysBetween } from "./dates.ts";
import type { AppTask } from "./tasks.ts";

/**
 * How urgent an open app task is, and why, so every surface (the Tasks page, Today, the dashboard
 * widget) orders tasks the same way and can say what to do next. Pure: `today` is the vault's date.
 */
export type TaskBucket = "overdue" | "today" | "tomorrow" | "week" | "later" | "none" | "done";

export type TaskUrgency = "overdue" | "today" | "soon" | "priority" | "stale" | "normal";

export interface TaskScore {
  score: number;
  /** A short human reason, e.g. "Overdue 3 days" or "Due today · high priority". */
  reason: string;
  urgency: TaskUrgency;
}

export const TASK_BUCKETS: Array<{ id: TaskBucket; label: string }> = [
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "week", label: "This week" },
  { id: "later", label: "Later" },
  { id: "none", label: "No date" },
  { id: "done", label: "Completed" },
];

const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function weekdayOf(day: string): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** The Sunday that closes the week (Monday to Sunday) containing `day`. */
export function endOfWeek(day: string): string {
  return addDays(day, 6 - weekdayOf(day));
}

export function taskBucket(task: Pick<AppTask, "done" | "due">, today: string): TaskBucket {
  if (task.done) return "done";

  if (!task.due) return "none";

  const days = daysBetween(today, task.due);

  if (days < 0) return "overdue";

  if (days === 0) return "today";

  if (days === 1) return "tomorrow";

  return task.due <= endOfWeek(today) ? "week" : "later";
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** "3 days", "2 weeks", "4 months": rounded down, at least one. */
export function taskSpan(days: number): string {
  if (days >= 60) return plural(Math.floor(days / 30), "month");

  if (days >= 14) return plural(Math.floor(days / 7), "week");

  return plural(Math.max(1, days), "day");
}

/** Whole days since the task was created (0 for today or a future timestamp). */
export function taskAge(task: Pick<AppTask, "createdAt">, today: string): number {
  return Math.max(0, daysBetween(task.createdAt.slice(0, 10), today));
}

export function scoreTask(
  task: Pick<AppTask, "done" | "due" | "priority" | "createdAt">,
  today: string,
): TaskScore {
  const high = task.priority === "high";
  const age = taskAge(task, today);
  const days = task.due ? daysBetween(today, task.due) : null;
  let score = 0;

  if (days === null) score = 8;
  else if (days < 0) score = 100 + Math.min(-days, 14) * 2;
  else if (days === 0) score = 80;
  else if (days === 1) score = 50;
  else if (days <= 7) score = 40 - days * 3;
  else score = Math.max(0, 12 - days / 4);

  if (high) score += 25;

  if (task.priority === "low") score -= 12;

  const stale = age >= 14 && (days === null || days > 7);

  if (stale) score += Math.min(18, (age - 7) / 2);

  if (task.done) return { score: -1, reason: "Completed", urgency: "normal" };

  const withPriority = (text: string) => (high ? `${text} · high priority` : text);

  if (days !== null && days < 0)
    return {
      score,
      reason: withPriority(days === -1 ? "Overdue since yesterday" : `Overdue ${taskSpan(-days)}`),
      urgency: "overdue",
    };

  if (days === 0) return { score, reason: withPriority("Due today"), urgency: "today" };

  if (days === 1) return { score, reason: withPriority("Due tomorrow"), urgency: "soon" };

  if (days !== null && days <= 6 && task.due)
    return {
      score,
      reason: withPriority(`Due ${WEEKDAY_NAMES[weekdayOf(task.due)]}`),
      urgency: "soon",
    };

  if (high) return { score, reason: "High priority", urgency: "priority" };

  if (stale) return { score, reason: `Waiting for ${taskSpan(age)}`, urgency: "stale" };

  if (days !== null) return { score, reason: `Due in ${taskSpan(days)}`, urgency: "normal" };

  return { score, reason: "Next in line", urgency: "normal" };
}

/** Open tasks by urgency (ties: earlier due, then older), completed ones most recent first. */
export function rankTasks<T extends AppTask>(tasks: readonly T[], today: string): T[] {
  const scores = new Map(tasks.map((task) => [task.id, scoreTask(task, today).score]));

  return tasks.toSorted((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;

    if (a.done) return b.updatedAt.localeCompare(a.updatedAt);

    return (
      (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0) ||
      (a.due ?? "9999-12-31").localeCompare(b.due ?? "9999-12-31") ||
      a.createdAt.localeCompare(b.createdAt)
    );
  });
}

/**
 * The one or two open tasks worth doing next. Only tasks with a real reason (due soon, overdue, high
 * priority or long waiting) are suggested; with none of those the oldest-ranked task stands in alone.
 */
export function nextUpTasks<T extends AppTask>(
  tasks: readonly T[],
  today: string,
  limit = 2,
): Array<{ task: T } & TaskScore> {
  const ranked = rankTasks(
    tasks.filter((task) => !task.done),
    today,
  ).map((task) => ({ task, ...scoreTask(task, today) }));

  const strong = ranked.filter((entry) => entry.urgency !== "normal" && entry.score >= 18);

  return (strong.length ? strong : ranked).slice(0, strong.length ? limit : 1);
}
