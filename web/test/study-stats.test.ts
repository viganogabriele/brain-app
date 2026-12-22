import { describe, expect, it } from "vite-plus/test";

import {
  finishPhase,
  newTimer,
  parseDuration,
  pauseTimer,
  resumeTimer,
  skipPhase,
  stopTimer,
  streakOf,
  timerText,
  weekStart,
} from "../src/lib/study-stats.ts";

const MINUTE = 60_000;

const settings = {
  mode: "pomodoro" as const,
  subjectId: "botany",
  focusMinutes: 25,
  breakMinutes: 5,
};

describe("study time", () => {
  it.each([
    ["90", 90],
    ["45m", 45],
    ["1h", 60],
    ["1h30", 90],
    ["1h 30m", 90],
    ["1:30", 90],
    ["1.5h", 90],
    ["1,5 h", 90],
    ["0", null],
    ["25h", null],
    ["soon", null],
    ["", null],
  ])("reads %j as %s minutes", (text, minutes) => {
    expect(parseDuration(text)).toBe(minutes);
  });

  it("starts weeks on Monday", () => {
    expect(weekStart("2026-03-01")).toBe("2026-02-23");
    expect(weekStart("2026-03-02")).toBe("2026-03-02");
  });

  it("keeps a streak alive until the day is over", () => {
    const days = new Map(
      ["2026-02-20", "2026-02-21", "2026-02-22", "2026-02-28", "2026-03-01"].map((day) => [
        day,
        30,
      ]),
    );

    expect(streakOf(days, "2026-03-02")).toEqual({ current: 2, best: 3, today: false });
    expect(streakOf(days, "2026-03-01")).toEqual({ current: 2, best: 3, today: true });
    expect(streakOf(days, "2026-03-03")).toEqual({ current: 0, best: 3, today: false });
    expect(streakOf(new Map(), "2026-03-03")).toEqual({ current: 0, best: 0, today: false });
  });
});

describe("study timer", () => {
  it("counts only the time it runs", () => {
    const paused = pauseTimer(newTimer(settings, 0), 10 * MINUTE);
    expect(timerText(paused, 60 * MINUTE)).toBe("15:00");

    const resumed = resumeTimer(paused, 60 * MINUTE);
    expect(timerText(resumed, 62 * MINUTE)).toBe("13:00");
    expect(stopTimer(resumed, 62 * MINUTE)).toMatchObject({
      timer: null,
      log: { minutes: 12, subjectId: "botany", startedAt: 0 },
    });
  });

  it("records a finished focus and goes on to the break", () => {
    const timer = newTimer(settings, 0);
    expect(finishPhase(timer, 24 * MINUTE)).toBeNull();
    expect(finishPhase(timer, 26 * MINUTE)).toMatchObject({
      log: { minutes: 25 },
      timer: { phase: "break", rounds: 1, elapsedMs: MINUTE, runningSince: 26 * MINUTE },
    });
  });

  it("never counts the time the app was closed as study", () => {
    const timer = newTimer(settings, 0);
    const later = 600 * MINUTE;
    expect(finishPhase(timer, later)).toMatchObject({
      log: { minutes: 25 },
      timer: { phase: "focus", rounds: 1, runningSince: null, elapsedMs: 0 },
    });
    expect(stopTimer(timer, later).log).toMatchObject({ minutes: 25 });
  });

  it("records what a skipped focus reached, and nothing for a break", () => {
    const early = skipPhase(newTimer(settings, 0), 10 * MINUTE);
    expect(early).toMatchObject({ log: { minutes: 10 }, timer: { phase: "break", rounds: 1 } });

    const rest = early.timer ?? null;

    if (!rest) throw new Error("A skipped focus goes on to its break");
    expect(stopTimer(rest, 12 * MINUTE).log).toBeUndefined();
    expect(skipPhase(rest, 12 * MINUTE).log).toBeUndefined();
  });

  it("records nothing under a minute, and any length on the stopwatch", () => {
    const stopwatch = newTimer({ ...settings, mode: "stopwatch" }, 0);
    expect(stopTimer(stopwatch, 20_000).log).toBeUndefined();
    expect(stopTimer(stopwatch, 95 * MINUTE).log).toMatchObject({ minutes: 95 });
    expect(timerText(stopwatch, 95 * MINUTE)).toBe("1:35:00");
    expect(finishPhase(stopwatch, 95 * MINUTE)).toBeNull();
  });
});
