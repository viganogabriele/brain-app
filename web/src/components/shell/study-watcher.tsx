import { phaseLength, timerElapsed } from "@brain/shared";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { useNow, useStudy, useTimerWrite } from "../../lib/study.ts";
import { finishPhase, minutesByDay, timerText } from "../../lib/study-stats.ts";
import { chime } from "../../lib/chime.ts";

/** How long to wait before recording a finished phase again, when the server could not be reached. */
const RETRY_MS = 15_000;

/**
 * Looks after the timer on every page: a pomodoro that runs out is recorded and followed by its break,
 * the tab title counts along, and reaching the day's goal is celebrated once.
 */
export function StudyWatcher() {
  const state = useStudy().data;
  const write = useTimerWrite();
  const timer = state?.clock.timer ?? null;
  const running = timer !== null && timer.runningSince !== null;
  const now = useNow(running);
  const pathname = useLocation({ select: (location) => location.pathname });
  const announced = useRef<string | null>(null);

  useEffect(() => {
    if (!timer || !running || !state) return;
    const length = phaseLength(timer);

    if (length === null || timerElapsed(timer, now) < length) return;
    // The version keeps one phase from being announced and recorded twice.
    const key = `${state.clock.version}`;

    if (announced.current === key) return;
    announced.current = key;
    const step = finishPhase(timer, now);

    if (!step) return;
    const focus = timer.phase === "focus";

    write(step, {
      quiet: true,
      // A laptop waking up often has no network yet: the round must not be lost.
      onFailed: () => {
        setTimeout(() => {
          if (announced.current === key) announced.current = null;
        }, RETRY_MS);
      },
      onSaved: () => {
        chime();
        toast.success(focus ? "Focus done — take a break" : "Break over — ready when you are");
      },
    });
  }, [timer, running, now, state, write]);

  const title = timer && running ? timerText(timer, now) : null;
  const phase = timer?.phase === "break" ? "Break" : "Focus";

  useEffect(() => {
    if (title === null) return undefined;
    const previous = document.title;
    document.title = `${title} · ${phase}`;

    return () => {
      document.title = previous;
    };
  }, [title, phase, pathname]);

  const done = state ? (minutesByDay(state.sessions).get(state.today) ?? 0) : null;
  const goal = state?.goals.dailyMinutes ?? 0;
  const today = state?.today;
  const last = useRef<{ day: string; done: number } | null>(null);

  useEffect(() => {
    if (done === null || today === undefined) return;
    const before = last.current;
    last.current = { day: today, done };

    if (before?.day === today && goal > 0 && before.done < goal && done >= goal)
      toast.success("Daily study goal reached");
  }, [done, goal, today]);

  return null;
}
