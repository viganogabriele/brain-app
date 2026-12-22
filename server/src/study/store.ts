import {
  DEFAULT_STUDY_GOALS,
  StudyGoalsSchema,
  StudySessionInputSchema,
  StudySessionSchema,
  StudySubjectInputSchema,
  StudySubjectSchema,
  StudyTimerStateSchema,
  StudyTimerUpdateSchema,
  todayIn,
  type StudyGoals,
  type StudySession,
  type StudySessionInput,
  type StudyState,
  type StudySubject,
  type StudySubjectInput,
  type StudyTimerState,
  type StudyTimerUpdate,
} from "@brain/shared";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { openAppDatabase } from "../database.ts";

const storedSubject = StudySubjectSchema.extend({
  exams: z
    .string()
    .transform((value) => JSON.parse(value))
    .pipe(StudySubjectSchema.shape.exams),
  archived: z
    .union([z.literal(0), z.literal(1)])
    .transform((value) => value === 1)
    .pipe(z.boolean()),
});

const TIMER_KEY = "study.timer";
const GOALS_KEY = "study.goals";

export function openStudyStore(path: string, options: { timezone: string; now?: () => Date }) {
  const db = openAppDatabase(path);
  const now = options.now ?? (() => new Date());

  function setting<S extends z.ZodType>(key: string, schema: S): z.infer<S> | null {
    const row = z
      .object({ value: z.string() })
      .optional()
      .parse(db.prepare("SELECT value FROM preferences WHERE key = ?").get(key));

    return row ? schema.parse(JSON.parse(row.value)) : null;
  }

  function keep(key: string, value: StudyGoals | StudyTimerState) {
    db.prepare(
      `INSERT INTO preferences (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run(key, JSON.stringify(value));
  }

  function subjects(): StudySubject[] {
    return db
      .prepare("SELECT * FROM study_subjects ORDER BY createdAt, name")
      .all()
      .map((row) => storedSubject.parse(row));
  }

  function sessions(): StudySession[] {
    return db
      .prepare("SELECT * FROM study_sessions ORDER BY day DESC, createdAt DESC, rowid DESC")
      .all()
      .map((row) => StudySessionSchema.parse(row));
  }

  const clock = (): StudyTimerState =>
    setting(TIMER_KEY, StudyTimerStateSchema) ?? { version: 0, timer: null };

  const goals = (): StudyGoals => setting(GOALS_KEY, StudyGoalsSchema) ?? DEFAULT_STUDY_GOALS;

  const knownSubject = (id: string | null) =>
    id !== null && db.prepare("SELECT 1 FROM study_subjects WHERE id = ?").get(id) !== undefined
      ? id
      : null;

  function findSession(id: string): StudySession | null {
    const row = db.prepare("SELECT * FROM study_sessions WHERE id = ?").get(id);

    return row ? StudySessionSchema.parse(row) : null;
  }

  function saveSubject(input: StudySubjectInput, id?: string): StudySubject | null {
    const parsed = StudySubjectInputSchema.parse(input);
    const subject = { ...parsed, exams: [...new Set(parsed.exams)].toSorted() };

    const row = {
      ...subject,
      id: id ?? randomUUID(),
      exams: JSON.stringify(subject.exams),
      archived: subject.archived ? 1 : 0,
    };

    if (id === undefined)
      db.prepare(
        `INSERT INTO study_subjects (id, name, color, cfu, weeklyMinutes, exams, archived, createdAt)
         VALUES (@id, @name, @color, @cfu, @weeklyMinutes, @exams, @archived, @createdAt)`,
      ).run({ ...row, createdAt: now().toISOString() });
    else if (
      db
        .prepare(
          `UPDATE study_subjects SET name = @name, color = @color, cfu = @cfu,
             weeklyMinutes = @weeklyMinutes, exams = @exams, archived = @archived WHERE id = @id`,
        )
        .run(row).changes === 0
    )
      return null;

    return { ...subject, id: row.id };
  }

  function saveSession(input: StudySessionInput, id?: string): StudySession | null {
    const parsed = StudySessionInputSchema.parse(input);
    const session = { ...parsed, subjectId: knownSubject(parsed.subjectId) };

    if (id === undefined) {
      const created = { ...session, id: randomUUID(), createdAt: now().toISOString() };

      db.prepare(
        `INSERT INTO study_sessions (id, subjectId, day, minutes, mode, note, createdAt)
         VALUES (@id, @subjectId, @day, @minutes, @mode, @note, @createdAt)`,
      ).run(created);

      return created;
    }

    db.prepare(
      `UPDATE study_sessions SET subjectId = @subjectId, day = @day, minutes = @minutes,
         mode = @mode, note = @note WHERE id = @id`,
    ).run({ ...session, id });

    return findSession(id);
  }

  return {
    state(): StudyState {
      return {
        today: todayIn(options.timezone, now()),
        subjects: subjects(),
        sessions: sessions(),
        goals: goals(),
        clock: clock(),
      };
    },
    saveSubject,
    saveSession,
    removeSubject(id: string): boolean {
      return db.prepare("DELETE FROM study_subjects WHERE id = ?").run(id).changes > 0;
    },
    removeSession(id: string): boolean {
      return db.prepare("DELETE FROM study_sessions WHERE id = ?").run(id).changes > 0;
    },
    /** Replaces the timer, unless another device replaced it since `baseVersion` was read. */
    setTimer(update: StudyTimerUpdate): StudyTimerState | "conflict" {
      const { baseVersion, timer, log } = StudyTimerUpdateSchema.parse(update);

      return db
        .transaction(() => {
          const current = clock();

          if (current.version !== baseVersion) return "conflict" as const;

          if (log) {
            const { startedAt, ...session } = log;

            saveSession({ ...session, day: todayIn(options.timezone, new Date(startedAt)) });
          }

          const next = { version: current.version + 1, timer };

          keep(TIMER_KEY, next);

          return next;
        })
        .immediate();
    },
    setGoals(input: StudyGoals): StudyGoals {
      const next = StudyGoalsSchema.parse(input);

      keep(GOALS_KEY, next);

      return next;
    },
    close(): void {
      db.close();
    },
  };
}

export type StudyStore = ReturnType<typeof openStudyStore>;
