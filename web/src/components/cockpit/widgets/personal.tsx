import { addDays, type YamlRecord, type YamlValue } from "@brain/shared";
import { CalendarCheck, Flame, Minus, Plus, Target } from "lucide-react";
import { motion } from "motion/react";

import { styleVars } from "../../../lib/style-vars.ts";
import { cn } from "../../../lib/utils.ts";
import { WidgetEmpty } from "./parts.tsx";
import { num, record, str, strings, type WidgetProps } from "./types.ts";

/* ---- habits -------------------------------------------------------------------------------------- */

/** How long checked days are kept in the file: enough for a streak, short enough to stay readable. */
const KEEP_DAYS = 120;

function streakOf(habit: string, log: YamlRecord, today: string): number {
  let streak = 0;
  // A habit not yet done today does not break yesterday's streak.
  let day = strings(log[today]).includes(habit) ? today : addDays(today, -1);

  while (strings(log[day]).includes(habit)) {
    streak += 1;
    day = addDays(day, -1);
  }

  return streak;
}

function toggled(log: YamlRecord, day: string, habit: string, today: string): YamlRecord {
  const done = strings(log[day]);
  const next = done.includes(habit) ? done.filter((entry) => entry !== habit) : [...done, habit];
  const oldest = addDays(today, -KEEP_DAYS);

  return Object.fromEntries(
    [...Object.entries(log).filter(([key]) => key !== day), [day, next]]
      .filter(([key, value]) => key >= oldest && strings(value).length > 0)
      .toSorted(([a], [b]) => String(a).localeCompare(String(b))),
  );
}

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "narrow", timeZone: "UTC" });

export function HabitsWidget({ options, meta, update }: WidgetProps) {
  // A habit listed twice is one habit: it has one row of ticks in the log.
  const habits = [...new Set(strings(options.habits))];
  const days = Math.min(21, Math.max(5, num(options.days, 7)));
  const log = record(options.log);
  const today = meta.today;
  const range = Array.from({ length: days }, (_, index) => addDays(today, index - days + 1));

  if (habits.length === 0) {
    return (
      <WidgetEmpty icon={<CalendarCheck className="size-5" />}>
        List your habits in the settings, one per line.
      </WidgetEmpty>
    );
  }

  return (
    <div
      className="flex h-full flex-col gap-3 overflow-x-auto"
      role="region"
      aria-label="Habits"
      tabIndex={0}
    >
      <div className="habit-grid" ref={styleVars({ "--days": days })}>
        <span />
        {range.map((day) => (
          <span
            key={day}
            className={cn(
              "text-center text-3xs uppercase",
              day === today ? "text-primary" : "text-muted-foreground",
            )}
          >
            {weekday.format(new Date(`${day}T00:00:00Z`))}
          </span>
        ))}
        <span />
        {habits.map((habit) => {
          const streak = streakOf(habit, log, today);

          return (
            <div key={habit} className="contents">
              <span className="truncate pr-2 text-sm">{habit}</span>
              {range.map((day) => {
                const done = strings(log[day]).includes(habit);

                return (
                  <button
                    key={day}
                    type="button"
                    aria-label={`${habit} on ${day}${done ? ", done" : ""}`}
                    aria-pressed={done}
                    onClick={() => update({ ...options, log: toggled(log, day, habit, today) })}
                    className="habit-cell"
                    data-today={day === today || undefined}
                  >
                    {done && (
                      <motion.span
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ type: "spring", stiffness: 600, damping: 22 }}
                        className="habit-dot"
                      />
                    )}
                  </button>
                );
              })}
              <span
                className={cn(
                  "flex items-center justify-end gap-1 text-xs tabular-nums",
                  streak > 0 ? "text-warning" : "text-muted-foreground",
                )}
              >
                {streak > 0 && <Flame aria-hidden="true" className="size-3" />}
                {streak}
                <span className="sr-only"> day streak</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---- goals --------------------------------------------------------------------------------------- */

interface Goal {
  label: string;
  current: number;
  target: number;
  unit: string;
}

function parseGoals(value: YamlValue | undefined): Goal[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry): Goal[] => {
    const line = str(entry);

    if (line) {
      const [label = "", current = "0", target = "100", unit = ""] = line
        .split("|")
        .map((part) => part.trim());

      return label
        ? [{ label, current: Number(current) || 0, target: Number(target) || 100, unit }]
        : [];
    }

    const object = record(entry);
    const label = str(object.label);

    return label
      ? [
          {
            label,
            current: num(object.current, 0),
            target: num(object.target, 100) || 100,
            unit: str(object.unit),
          },
        ]
      : [];
  });
}

/** Goals are written back as readable lines: `Label | now | target | unit`. */
function goalValue(goal: Goal): string {
  return [goal.label, goal.current, goal.target, goal.unit]
    .filter((part) => part !== "")
    .join(" | ");
}

export function GoalsWidget({ options, update }: WidgetProps) {
  const goals = parseGoals(options.goals);
  const step = num(options.step, 1);

  if (goals.length === 0) {
    return (
      <WidgetEmpty icon={<Target className="size-5" />}>
        Add goals in the settings: “Label | now | target | unit”.
      </WidgetEmpty>
    );
  }

  // Two goals can share a label; each keeps its own row.
  const seen = new Map<string, number>();

  const keys = goals.map((goal) => {
    const count = seen.get(goal.label) ?? 0;
    seen.set(goal.label, count + 1);

    return `${goal.label}#${count}`;
  });

  const change = (index: number, delta: number) =>
    update({
      ...options,
      goals: goals.map((goal, other) =>
        goalValue(
          other === index
            ? { ...goal, current: Math.max(0, Math.round((goal.current + delta) * 100) / 100) }
            : goal,
        ),
      ),
    });

  return (
    <ul className="flex h-full flex-col justify-center gap-4">
      {goals.map((goal, index) => {
        const ratio = Math.min(1, goal.current / goal.target);

        return (
          <li key={keys[index]} className="group flex flex-col gap-1.5">
            <div className="flex items-baseline gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{goal.label}</span>
              <span className="tabular-nums text-muted-foreground">
                <span className="text-foreground">{goal.current}</span> / {goal.target}
                {goal.unit && ` ${goal.unit}`}
              </span>
              <span className="hover-reveal flex gap-1">
                <button
                  type="button"
                  aria-label={`Less ${goal.label}`}
                  className="edit-button"
                  onClick={() => change(index, -step)}
                >
                  <Minus className="size-3" />
                </button>
                <button
                  type="button"
                  aria-label={`More ${goal.label}`}
                  className="edit-button"
                  onClick={() => change(index, step)}
                >
                  <Plus className="size-3" />
                </button>
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={goal.label}
              aria-valuemin={0}
              aria-valuemax={goal.target}
              aria-valuenow={goal.current}
              className="h-2 overflow-hidden rounded-full bg-raised-strong"
            >
              <motion.div
                className="goal-bar h-full rounded-full"
                data-done={ratio >= 1 || undefined}
                initial={{ width: 0 }}
                animate={{ width: `${ratio * 100}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 22 }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
