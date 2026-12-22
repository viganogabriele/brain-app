import {
  addDays,
  daysBetween,
  phaseLength,
  timerElapsed,
  type StudySession,
  type StudySubject,
  type StudyTimer,
  type StudyTimerUpdate,
} from "@brain/shared";

/** Arithmetic on study time and the timer; no React, no network. */

/** "45 min", "1 h", "1 h 30 min". */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (!hours) return `${rest} min`;

  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** "45m", "1h", "1h 30": the same, for tight places. */
export function shortMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (!hours) return `${rest}m`;

  return rest ? `${hours}h ${String(rest).padStart(2, "0")}` : `${hours}h`;
}

/**
 * How long, as people type it: "90", "90m", "1h30", "1h 30m", "1:30", "1.5h", "1,5 h".
 * A bare number is minutes. Null when it is not a time between a minute and a day.
 */
export function parseDuration(text: string): number | null {
  const value = text.trim().toLowerCase().replaceAll(",", ".").replaceAll(/\s+/g, "");
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(value);
  const plain = /^(\d{1,4})(?:m|min|mins)?$/.exec(value);
  const hours = /^(\d{1,2}(?:\.\d+)?)h(?:(\d{1,2})(?:m|min)?)?$/.exec(value);
  let minutes: number;

  if (clock) minutes = Number(clock[1]) * 60 + Number(clock[2]);
  else if (plain) minutes = Number(plain[1]);
  else if (hours) minutes = Math.round(Number(hours[1]) * 60) + Number(hours[2] ?? 0);
  else return null;

  return minutes >= 1 && minutes <= 1440 ? minutes : null;
}

/** "04:59", or "1:04:59" from an hour up. */
export function clockText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, "0");
  const rest = String(seconds % 60).padStart(2, "0");

  return hours ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`;
}

/** What the timer shows: the time left of a pomodoro phase, the time gone on a stopwatch. */
export function timerText(timer: StudyTimer, now: number): string {
  const elapsed = timerElapsed(timer, now);
  const length = phaseLength(timer);

  return clockText(length === null ? elapsed : Math.ceil((length - elapsed) / 1000) * 1000);
}

/** The Monday of a day's week. */
export function weekStart(day: string): string {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

  return addDays(day, -weekday);
}

export function minutesByDay(sessions: StudySession[]): Map<string, number> {
  const totals = new Map<string, number>();

  for (const session of sessions)
    totals.set(session.day, (totals.get(session.day) ?? 0) + session.minutes);

  return totals;
}

/** The minutes of the sessions from `from` to `to`, both included. */
export function minutesBetween(sessions: StudySession[], from: string, to: string): number {
  return sessions.reduce(
    (sum, session) => (session.day >= from && session.day <= to ? sum + session.minutes : sum),
    0,
  );
}

export interface Streak {
  /** Days in a row ending today, or yesterday while today has nothing yet. */
  current: number;
  best: number;
  /** Whether today already counts. */
  today: boolean;
}

export function streakOf(totals: Map<string, number>, today: string): Streak {
  let current = 0;
  let day = totals.has(today) ? today : addDays(today, -1);

  while (totals.has(day)) {
    current += 1;
    day = addDays(day, -1);
  }

  let best = 0;
  let run = 0;
  let previous: string | null = null;

  for (const next of [...totals.keys()].toSorted()) {
    run = previous !== null && daysBetween(previous, next) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = next;
  }

  return { current, best: Math.max(best, current), today: totals.has(today) };
}

/** The next sitting of a subject, today included. */
export function nextExam(
  subject: StudySubject,
  today: string,
): { day: string; days: number } | null {
  const day = subject.exams.find((exam) => exam >= today);

  return day === undefined ? null : { day, days: daysBetween(today, day) };
}

export function newTimer(
  settings: Pick<StudyTimer, "mode" | "subjectId" | "focusMinutes" | "breakMinutes">,
  now: number,
): StudyTimer {
  return {
    ...settings,
    phase: "focus",
    runningSince: now,
    elapsedMs: 0,
    startedAt: now,
    rounds: 0,
  };
}

export function pauseTimer(timer: StudyTimer, now: number): StudyTimer {
  return { ...timer, runningSince: null, elapsedMs: timerElapsed(timer, now) };
}

export function resumeTimer(timer: StudyTimer, now: number): StudyTimer {
  // A phase that had not begun yet counts for the day it begins on.
  return { ...timer, runningSince: now, startedAt: timer.elapsedMs ? timer.startedAt : now };
}

export type TimerStep = Pick<StudyTimerUpdate, "timer" | "log">;

function focusLog(timer: StudyTimer, ms: number): StudyTimerUpdate["log"] {
  const minutes = Math.min(1440, Math.round(ms / 60_000));

  if (timer.phase !== "focus" || minutes < 1) return undefined;

  return { subjectId: timer.subjectId, mode: timer.mode, minutes, startedAt: timer.startedAt };
}

/** Ending the timer by hand: the focus time so far is recorded, a break is just dropped. */
export function stopTimer(timer: StudyTimer, now: number): TimerStep {
  const length = phaseLength(timer);
  const elapsed = timerElapsed(timer, now);

  return {
    timer: null,
    log: focusLog(timer, length === null ? elapsed : Math.min(elapsed, length)),
  };
}

/**
 * The step after a pomodoro phase ran out: a finished focus is recorded and its break starts; a
 * finished break waits for the next round to be started. Time that passed with the app closed counts
 * against the break, never as study.
 */
export function finishPhase(timer: StudyTimer, now: number): TimerStep | null {
  const length = phaseLength(timer);

  if (length === null) return null;
  const over = timerElapsed(timer, now) - length;

  if (over < 0) return null;

  const ready: StudyTimer = {
    ...timer,
    phase: "focus",
    runningSince: null,
    elapsedMs: 0,
    startedAt: now,
  };

  if (timer.phase === "break") return { timer: ready };

  const rounds = timer.rounds + 1;
  const rest = timer.breakMinutes * 60_000;

  return {
    log: focusLog(timer, length),
    timer:
      over >= rest
        ? { ...ready, rounds }
        : { ...ready, phase: "break", rounds, runningSince: now, elapsedMs: over },
  };
}

/** Skipping a break, or ending a focus early and going on to the break. */
export function skipPhase(timer: StudyTimer, now: number): TimerStep {
  if (timer.phase === "break")
    return {
      timer: { ...timer, phase: "focus", runningSince: now, elapsedMs: 0, startedAt: now },
    };

  return {
    log: stopTimer(timer, now).log,
    timer: {
      ...timer,
      phase: "break",
      rounds: timer.rounds + 1,
      runningSince: now,
      elapsedMs: 0,
      startedAt: now,
    },
  };
}
