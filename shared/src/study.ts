import { z } from "zod";

/**
 * Study tracking: the subjects, the time spent on them and the one running timer. Application-owned data
 * (the app's database, like tasks), not vault Markdown.
 *
 *   GET  /api/study                        → StudyState
 *   POST /api/study/subjects               StudySubjectInput → StudySubject
 *   POST /api/study/subjects/:id           StudySubjectInput → StudySubject
 *   POST /api/study/subjects/:id/remove    (its sessions stay, without a subject)
 *   POST /api/study/sessions               StudySessionInput → StudySession
 *   POST /api/study/sessions/:id           StudySessionInput → StudySession
 *   POST /api/study/sessions/:id/remove
 *   POST /api/study/timer                  StudyTimerUpdate → StudyTimerState (409 when it moved on)
 *   POST /api/study/goals                  StudyGoals → StudyGoals
 */

export const STUDY_COLORS = ["blue", "violet", "teal", "pink", "amber", "lime"] as const;

export const StudyColorSchema = z.enum(STUDY_COLORS);

export type StudyColor = z.infer<typeof StudyColorSchema>;

const Day = z.iso.date();

export const StudySubjectInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: StudyColorSchema,
  cfu: z.number().int().min(0).max(60).nullable().default(null),
  /** What is aimed for in a week; null for no goal of its own. */
  weeklyMinutes: z.number().int().min(0).max(10_080).nullable().default(null),
  /** Exam sittings, oldest first. */
  exams: z.array(Day).max(12).default([]),
  archived: z.boolean().default(false),
});

export type StudySubjectInput = z.input<typeof StudySubjectInputSchema>;

export const StudySubjectSchema = StudySubjectInputSchema.extend({ id: z.string() });

export type StudySubject = z.infer<typeof StudySubjectSchema>;

export const STUDY_MODES = ["pomodoro", "stopwatch", "manual"] as const;

const Minutes = z.number().int().min(1).max(1440);

export const StudySessionInputSchema = z.object({
  subjectId: z.string().nullable(),
  day: Day,
  minutes: Minutes,
  mode: z.enum(STUDY_MODES),
  note: z.string().max(500).default(""),
});

export type StudySessionInput = z.input<typeof StudySessionInputSchema>;

export const StudySessionSchema = StudySessionInputSchema.extend({
  id: z.string(),
  createdAt: z.string(),
});

export type StudySession = z.infer<typeof StudySessionSchema>;

/** The running (or paused) timer. Times are epoch milliseconds, so every device shows the same clock. */
export const StudyTimerSchema = z.object({
  mode: z.enum(["pomodoro", "stopwatch"]),
  subjectId: z.string().nullable(),
  phase: z.enum(["focus", "break"]),
  focusMinutes: z.number().int().min(1).max(180),
  breakMinutes: z.number().int().min(1).max(60),
  /** When the current run began; null while paused. */
  runningSince: z.number().nullable(),
  /** What the earlier runs of this phase add up to. */
  elapsedMs: z.number().min(0),
  /** When the phase first started: the day its time counts for. */
  startedAt: z.number(),
  rounds: z.number().int().min(0),
});

export type StudyTimer = z.infer<typeof StudyTimerSchema>;

export const StudyTimerStateSchema = z.object({
  version: z.number().int(),
  timer: StudyTimerSchema.nullable(),
});

export type StudyTimerState = z.infer<typeof StudyTimerStateSchema>;

export const StudyTimerUpdateSchema = z.object({
  baseVersion: z.number().int(),
  timer: StudyTimerSchema.nullable(),
  /** Time to record in the same step, so two devices never record a round twice. */
  log: StudySessionInputSchema.omit({ day: true }).extend({ startedAt: z.number() }).optional(),
});

export type StudyTimerUpdate = z.input<typeof StudyTimerUpdateSchema>;

export const StudyGoalsSchema = z.object({
  dailyMinutes: z.number().int().min(0).max(1440),
  weeklyMinutes: z.number().int().min(0).max(10_080),
});

export type StudyGoals = z.infer<typeof StudyGoalsSchema>;

export const DEFAULT_STUDY_GOALS: StudyGoals = { dailyMinutes: 180, weeklyMinutes: 1200 };

export const StudyStateSchema = z.object({
  today: Day,
  subjects: z.array(StudySubjectSchema),
  /** Newest day first. */
  sessions: z.array(StudySessionSchema),
  goals: StudyGoalsSchema,
  clock: StudyTimerStateSchema,
});

export type StudyState = z.infer<typeof StudyStateSchema>;

export const StudyRemovedSchema = z.object({ removed: z.literal(true) });

/** How long the timer's current phase has run. */
export function timerElapsed(timer: StudyTimer, now: number): number {
  const running = timer.runningSince === null ? 0 : Math.max(0, now - timer.runningSince);

  return timer.elapsedMs + running;
}

/** The length of a pomodoro phase; a stopwatch has none. */
export function phaseLength(timer: StudyTimer): number | null {
  if (timer.mode === "stopwatch") return null;

  return (timer.phase === "focus" ? timer.focusMinutes : timer.breakMinutes) * 60_000;
}
