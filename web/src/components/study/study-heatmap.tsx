import { addDays, type StudyState } from "@brain/shared";

import { formatMinutes, minutesByDay, weekStart } from "../../lib/study-stats.ts";
import { styleVars } from "../../lib/style-vars.ts";
import { dayLabel } from "./format.ts";

const monthName = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

function startAtEnd(element: HTMLElement | null) {
  if (element) element.scrollLeft = element.scrollWidth;
}

/** Half a year of study, a square a day; the brightest ones met the daily goal. */
export function StudyHeatmap({ state, weeks = 26 }: { state: StudyState; weeks?: number }) {
  const totals = minutesByDay(state.sessions);
  const first = addDays(weekStart(state.today), -7 * (weeks - 1));
  const days: string[] = [];

  for (let day = first; day <= state.today; day = addDays(day, 1)) days.push(day);

  const goal = state.goals.dailyMinutes || Math.max(60, ...totals.values());

  const level = (minutes: number) =>
    minutes === 0 ? 0 : Math.min(4, Math.max(1, Math.floor((minutes / goal) * 4)));

  const months = Array.from({ length: weeks }, (_, week) => {
    const start = days.slice(week * 7, week * 7 + 7).find((day) => day.endsWith("-01"));

    return start ? monthName.format(new Date(`${start}T00:00:00Z`)) : "";
  });

  const studied = days.filter((day) => totals.has(day));
  const total = studied.reduce((sum, day) => sum + (totals.get(day) ?? 0), 0);
  const summary = `${formatMinutes(total)} on ${studied.length} of the last ${days.length} days.`;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-subtle-foreground">{summary}</p>
      <div
        className="overflow-x-auto pb-1"
        role="region"
        aria-label="Study heatmap"
        tabIndex={0}
        // The newest days are on the right: a narrow screen starts there.
        ref={startAtEnd}
      >
        <div
          role="img"
          aria-label={summary}
          className="heatmap"
          ref={styleVars({ "--weeks": weeks })}
        >
          <span aria-hidden="true" />
          <div aria-hidden="true" className="heatmap-months">
            {months.map((month, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- one label slot per week column
              <span key={index}>{month}</span>
            ))}
          </div>
          <div aria-hidden="true" className="heatmap-days">
            <span />
            <span>Tue</span>
            <span />
            <span>Thu</span>
            <span />
            <span>Sat</span>
            <span />
          </div>
          <div className="heatmap-grid">
            {days.map((day) => (
              <span
                key={day}
                className="heatmap-cell"
                data-level={level(totals.get(day) ?? 0)}
                data-tip={`${dayLabel(day, state.today)}: ${formatMinutes(totals.get(day) ?? 0)}`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
