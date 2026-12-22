import { addDays, type StudyState } from "@brain/shared";
import { Flame } from "lucide-react";

import {
  formatMinutes,
  minutesBetween,
  minutesByDay,
  shortMinutes,
  streakOf,
  weekStart,
} from "../../lib/study-stats.ts";
import { styleVars } from "../../lib/style-vars.ts";
import { Ring } from "../cockpit/widgets/parts.tsx";
import { Button } from "../ui/button.tsx";
import { Panel } from "./panel.tsx";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Today against the daily goal, the streak and the week: what makes coming back worth it. */
export function TodayCard({ state, onGoals }: { state: StudyState; onGoals: () => void }) {
  const { sessions, goals, today } = state;
  const totals = minutesByDay(sessions);
  const done = totals.get(today) ?? 0;
  const streak = streakOf(totals, today);
  const monday = weekStart(today);
  const week = minutesBetween(sessions, monday, addDays(monday, 6));
  const lastWeek = minutesBetween(sessions, addDays(monday, -7), addDays(today, -7));

  const days = WEEKDAYS.map((name, index) => {
    const day = addDays(monday, index);

    return { name, day, minutes: totals.get(day) ?? 0 };
  });

  const scale = Math.max(goals.dailyMinutes, ...days.map((day) => day.minutes), 1);
  const left = goals.dailyMinutes - done;

  return (
    <Panel
      title="Today"
      icon={Flame}
      area="today"
      actions={
        <Button variant="ghost" size="sm" onClick={onGoals}>
          Goals
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <Ring value={goals.dailyMinutes ? done / goals.dailyMinutes : 0} size={112} stroke={8}>
          <span className="text-center text-lg font-medium tabular-nums">{shortMinutes(done)}</span>
        </Ring>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex items-center gap-2 text-2xl font-light">
            <Flame
              aria-hidden="true"
              className={streak.today ? "size-5 text-warning" : "size-5 text-muted-foreground"}
            />
            <span className="tabular-nums">{streak.current}</span>
            <span className="text-sm text-muted-foreground">
              day streak <span className="whitespace-nowrap">· best {streak.best}</span>
            </span>
          </p>
          <p className="text-sm text-subtle-foreground">
            {!goals.dailyMinutes
              ? `${formatMinutes(done)} today`
              : left <= 0
                ? "Daily goal reached."
                : `${formatMinutes(left)} to today's goal.`}
          </p>
          {streak.current > 0 && !streak.today && (
            <p className="text-sm text-warning">Study today to keep the streak.</p>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
          <span className="font-medium">This week</span>
          <span className="tabular-nums text-muted-foreground">
            {formatMinutes(week)}
            {goals.weeklyMinutes > 0 && ` of ${formatMinutes(goals.weeklyMinutes)}`}
          </span>
        </p>
        {goals.weeklyMinutes > 0 && (
          <div
            className="study-meter"
            ref={styleVars({ "--ratio": Math.min(1, week / goals.weeklyMinutes) })}
          >
            <span />
          </div>
        )}
        {lastWeek > 0 && (
          <p className="text-xs text-muted-foreground">
            {week === lastWeek
              ? "Level with last week at this point."
              : `${formatMinutes(Math.abs(week - lastWeek))} ${week > lastWeek ? "ahead of" : "behind"} last week at this point.`}
          </p>
        )}
      </div>

      <ol className="study-week flex-1" aria-label="Minutes studied each day this week">
        {days.map((day) => (
          <li
            key={day.day}
            data-today={day.day === today || undefined}
            data-met={(goals.dailyMinutes > 0 && day.minutes >= goals.dailyMinutes) || undefined}
            data-tip={`${day.name}: ${formatMinutes(day.minutes)}`}
          >
            <div data-bar aria-hidden="true">
              <span ref={styleVars({ "--ratio": day.minutes / scale })} />
            </div>
            <span className="block text-2xs text-muted-foreground">
              {day.name}
              <span className="sr-only">: {formatMinutes(day.minutes)}</span>
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
