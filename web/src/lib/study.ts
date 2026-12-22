import {
  StudyGoalsSchema,
  StudyRemovedSchema,
  StudySessionSchema,
  StudyStateSchema,
  StudySubjectSchema,
  StudyTimerSchema,
  StudyTimerStateSchema,
  type StudyGoals,
  type StudySessionInput,
  type StudyState,
  type StudySubjectInput,
} from "@brain/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { z } from "zod";

import { ApiRequestError } from "./api.ts";
import { useApiClient } from "./queries.ts";
import {
  newTimer,
  pauseTimer,
  resumeTimer,
  skipPhase,
  stopTimer,
  type TimerStep,
} from "./study-stats.ts";

const KEY = ["study"] as const;

const TimerSettingsSchema = StudyTimerSchema.pick({
  mode: true,
  subjectId: true,
  focusMinutes: true,
  breakMinutes: true,
});

export type TimerSettings = z.infer<typeof TimerSettingsSchema>;

const SETTINGS_KEY = "brain.study.timer";

/** How this device last set the timer: what Start begins, on any page. */
export function timerSettings(): TimerSettings {
  try {
    const stored = TimerSettingsSchema.safeParse(
      JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null"),
    );

    if (stored.success) return stored.data;
  } catch {
    // unreadable storage
  }

  return { mode: "pomodoro", subjectId: null, focusMinutes: 25, breakMinutes: 5 };
}

export function keepTimerSettings(settings: TimerSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // storage can be unavailable
  }
}

export function useStudy() {
  const api = useApiClient();

  return useQuery({
    queryKey: KEY,
    queryFn: () => api.get("study", StudyStateSchema),
    // "Today" comes from the server; a tab left open past midnight picks the new day up.
    refetchInterval: 10 * 60_000,
  });
}

/** The time now, ticking while `running`. */
export function useNow(running: boolean, every = 250): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!running) return undefined;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), every);

    return () => clearInterval(interval);
  }, [running, every]);

  return running ? now : Date.now();
}

function useStudyWrite<Input, Output>(
  path: (input: Input) => string,
  body: (input: Input) => object,
  schema: z.ZodType<Output>,
) {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation<Output, Error, Input>({
    mutationKey: ["study", "write"],
    mutationFn: (input) => api.post(path(input), body(input), schema),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
    onError: (error) => {
      toast.error(error.message || "Could not save");
    },
  });
}

export function useSaveSubject() {
  return useStudyWrite(
    ({ id }: { id?: string; input: StudySubjectInput }) =>
      id ? `study/subjects/${id}` : "study/subjects",
    ({ input }) => input,
    StudySubjectSchema,
  );
}

export function useRemoveSubject() {
  return useStudyWrite(
    (id: string) => `study/subjects/${id}/remove`,
    () => ({}),
    StudyRemovedSchema,
  );
}

export function useSaveSession() {
  return useStudyWrite(
    ({ id }: { id?: string; input: StudySessionInput }) =>
      id ? `study/sessions/${id}` : "study/sessions",
    ({ input }) => input,
    StudySessionSchema,
  );
}

export function useRemoveSession() {
  return useStudyWrite(
    (id: string) => `study/sessions/${id}/remove`,
    () => ({}),
    StudyRemovedSchema,
  );
}

export function useSaveGoals() {
  return useStudyWrite(
    () => "study/goals",
    (goals: StudyGoals) => goals,
    StudyGoalsSchema,
  );
}

/**
 * Writes the timer. The screen moves at once; the server refuses a step based on a timer another device
 * has since changed, and the newer one is shown instead. Writes run one after the other, in order.
 */
export function useTimerWrite() {
  const api = useApiClient();
  const client = useQueryClient();

  const mutation = useMutation({
    mutationKey: ["study", "timer"],
    scope: { id: "study-timer" },
    mutationFn: (step: TimerStep & { baseVersion: number; quiet?: boolean }) =>
      api.post(
        "study/timer",
        { baseVersion: step.baseVersion, timer: step.timer, log: step.log },
        StudyTimerStateSchema,
      ),
    onMutate: async (step) => {
      await client.cancelQueries({ queryKey: KEY });
      client.setQueryData<StudyState>(
        KEY,
        (state) =>
          state && { ...state, clock: { version: step.baseVersion + 1, timer: step.timer } },
      );
    },
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
    onError: (error, step) => {
      const conflict = error instanceof ApiRequestError && error.status === 409;

      if (step.quiet && conflict) return;
      toast.error(conflict ? "The timer changed on another device" : "Could not save the timer");
    },
  });

  return (
    step: TimerStep,
    options: { quiet?: boolean; onSaved?: () => void; onFailed?: () => void } = {},
  ) => {
    const version = client.getQueryData<StudyState>(KEY)?.clock.version ?? 0;

    mutation.mutate(
      { ...step, baseVersion: version, quiet: options.quiet },
      { onSuccess: options.onSaved, onError: options.onFailed },
    );
  };
}

/** The buttons of the timer. */
export function useTimerControls() {
  const write = useTimerWrite();
  const client = useQueryClient();
  const current = () => client.getQueryData<StudyState>(KEY)?.clock.timer ?? null;

  return {
    start: (settings: TimerSettings) => {
      write({ timer: newTimer(settings, Date.now()) });
    },
    /** Starts, pauses or resumes the timer that is there. */
    toggle: () => {
      const timer = current();

      if (!timer) return;
      write({
        timer:
          timer.runningSince === null
            ? resumeTimer(timer, Date.now())
            : pauseTimer(timer, Date.now()),
      });
    },
    change: (patch: Pick<TimerSettings, "subjectId">) => {
      const timer = current();

      if (timer) write({ timer: { ...timer, ...patch } });
    },
    skip: () => {
      const timer = current();

      if (timer) write(skipPhase(timer, Date.now()));
    },
    /** Ends the timer and records the focus time; says what was recorded. */
    finish: () => {
      const timer = current();

      if (!timer) return;
      const step = stopTimer(timer, Date.now());

      write(step, {
        onSaved: () => {
          if (step.log) toast.success(`Saved ${step.log.minutes} min`);
          else if (timer.phase === "focus") toast("Under a minute — nothing to save");
        },
      });
    },
    discard: () => {
      write({ timer: null });
    },
  };
}
