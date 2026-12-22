import { addDays } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { Flame, Pause, Play } from "lucide-react";

import { timerSettings, useNow, useStudy, useTimerControls } from "../../../lib/study.ts";
import {
  formatMinutes,
  minutesBetween,
  minutesByDay,
  nextExam,
  shortMinutes,
  streakOf,
  timerText,
  weekStart,
} from "../../../lib/study-stats.ts";
import { styleVars } from "../../../lib/style-vars.ts";
import { Button } from "../../ui/button.tsx";
import { Ring, WidgetLoading, queryState } from "./parts.tsx";

/** The study day on one line: time against the goal, the streak, the week, the next exam and the timer. */
export function StudyWidget() {
  const study = useStudy();
  const controls = useTimerControls();
  const timer = study.data?.clock.timer ?? null;
  const running = timer !== null && timer.runningSince !== null;
  const now = useNow(running, 500);
  const state = queryState(study, <WidgetLoading rows={2} />);

  if (state || !study.data) return state;

  const { sessions, subjects, goals, today } = study.data;
  const totals = minutesByDay(sessions);
  const done = totals.get(today) ?? 0;
  const streak = streakOf(totals, today);
  const monday = weekStart(today);
  const week = minutesBetween(sessions, monday, addDays(monday, 6));

  const exam = subjects
    .flatMap((subject) => {
      const next = subject.archived ? null : nextExam(subject, today);

      return next ? [{ name: subject.name, days: next.days }] : [];
    })
    .toSorted((a, b) => a.days - b.days)[0];

  function press() {
    if (timer) return controls.toggle();
    const settings = timerSettings();
    const known = subjects.some((entry) => entry.id === settings.subjectId && !entry.archived);

    return controls.start({ ...settings, subjectId: known ? settings.subjectId : null });
  }

  return (
    <div className="flex h-full flex-wrap items-center gap-x-8 gap-y-4">
      <div className="flex items-center gap-4">
        <Ring value={goals.dailyMinutes ? done / goals.dailyMinutes : 0} size={76} stroke={6}>
          <span className="text-sm font-medium tabular-nums">{shortMinutes(done)}</span>
        </Ring>
        <div className="space-y-0.5">
          <p className="text-sm">
            {goals.dailyMinutes ? `of ${formatMinutes(goals.dailyMinutes)} today` : "today"}
          </p>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Flame
              aria-hidden="true"
              className={streak.today ? "size-4 text-warning" : "size-4 text-muted-foreground"}
            />
            {streak.current} day streak
          </p>
        </div>
      </div>
      <div className="min-w-48 flex-1 space-y-2">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
          <span>This week</span>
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
        {exam ? (
          <p className="text-xs text-muted-foreground">
            {exam.name}:{" "}
            {exam.days === 0
              ? "exam today"
              : `exam in ${exam.days} ${exam.days === 1 ? "day" : "days"}`}
          </p>
        ) : (
          subjects.length === 0 && (
            <Link to="/study" className="text-xs text-primary">
              Add your subjects
            </Link>
          )
        )}
      </div>
      <Button variant={running ? "outline" : "default"} onClick={press}>
        {running ? <Pause /> : <Play />}
        <span className="tabular-nums">
          {timer ? `${running ? "Pause" : "Resume"} · ${timerText(timer, now)}` : "Start studying"}
        </span>
      </Button>
    </div>
  );
}
