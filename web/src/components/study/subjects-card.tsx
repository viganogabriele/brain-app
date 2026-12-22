import {
  addDays,
  STUDY_COLORS,
  type StudyColor,
  type StudyState,
  type StudySubject,
} from "@brain/shared";
import { BookOpen, Pencil, Play, Plus } from "lucide-react";
import { useState } from "react";

import { timerSettings, useTimerControls } from "../../lib/study.ts";
import { formatMinutes, minutesBetween, nextExam, weekStart } from "../../lib/study-stats.ts";
import { styleVars } from "../../lib/style-vars.ts";
import { cn } from "../../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { examDate } from "./format.ts";
import { Panel, SubjectDot } from "./panel.tsx";
import { SubjectDialog } from "./subject-dialog.tsx";

/** The colour the fewest subjects have, so neighbours differ. */
function freeColor(subjects: StudySubject[]): StudyColor {
  const uses = (color: StudyColor) => subjects.filter((subject) => subject.color === color).length;

  return STUDY_COLORS.toSorted((a, b) => uses(a) - uses(b))[0] ?? "blue";
}

export function SubjectsCard({ state }: { state: StudyState }) {
  const controls = useTimerControls();
  const [editing, setEditing] = useState<StudySubject | null>(null);
  const [adding, setAdding] = useState(false);
  const [archived, setArchived] = useState(false);
  const { subjects, sessions, today, clock } = state;
  const monday = weekStart(today);
  const hidden = subjects.filter((subject) => subject.archived).length;

  // The nearest exam first, then in the order they were added.
  const shown = subjects
    .filter((subject) => archived || !subject.archived)
    .map((subject) => ({ subject, exam: nextExam(subject, today) }))
    .toSorted((a, b) => (a.exam?.days ?? Infinity) - (b.exam?.days ?? Infinity));

  return (
    <Panel
      title="Subjects"
      icon={BookOpen}
      area="subjects"
      actions={
        <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
          <Plus />
          Add subject
        </Button>
      }
    >
      {shown.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center">
          <p className="max-w-xs text-sm text-balance text-subtle-foreground">
            Add your courses to see how much time each one gets, and how far the exam is.
          </p>
          <Button variant="soft" onClick={() => setAdding(true)}>
            <Plus />
            Add your first subject
          </Button>
        </div>
      ) : (
        <ul className="flex flex-col gap-1">
          {shown.map(({ subject, exam }) => {
            const own = sessions.filter((session) => session.subjectId === subject.id);
            const week = minutesBetween(own, monday, addDays(monday, 6));
            const total = own.reduce((sum, session) => sum + session.minutes, 0);

            return (
              <li key={subject.id} className="study-row">
                <SubjectDot color={subject.color} />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span className="truncate font-medium">{subject.name}</span>
                    {exam && (
                      <span
                        className={cn(
                          "text-xs",
                          exam.days <= 14 ? "text-warning" : "text-muted-foreground",
                        )}
                        data-tip={`Exam on ${examDate(exam.day)}`}
                      >
                        {exam.days === 0
                          ? "Exam today"
                          : `Exam in ${exam.days} ${exam.days === 1 ? "day" : "days"}`}
                      </span>
                    )}
                  </p>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {subject.weeklyMinutes
                      ? `${formatMinutes(week)} of ${formatMinutes(subject.weeklyMinutes)} this week`
                      : `${formatMinutes(week)} this week`}
                    {" · "}
                    {formatMinutes(total)} in total
                    {subject.cfu ? ` · ${subject.cfu} CFU` : ""}
                    {subject.archived ? " · archived" : ""}
                  </p>
                  {subject.weeklyMinutes !== null && (
                    <div
                      className="study-meter"
                      data-tone={subject.color}
                      ref={styleVars({ "--ratio": Math.min(1, week / subject.weeklyMinutes) })}
                    >
                      <span />
                    </div>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${subject.name}`}
                  data-tip="Edit"
                  onClick={() => setEditing(subject)}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label={`Study ${subject.name} now`}
                  data-tip={clock.timer ? "A timer is already going" : "Start the timer"}
                  disabled={clock.timer !== null || subject.archived}
                  onClick={() => controls.start({ ...timerSettings(), subjectId: subject.id })}
                >
                  <Play />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {hidden > 0 && (
        <div className="mt-auto">
          <Button variant="ghost" size="sm" onClick={() => setArchived((value) => !value)}>
            {archived ? "Hide archived" : `Show ${hidden} archived`}
          </Button>
        </div>
      )}
      {adding && (
        <SubjectDialog open color={freeColor(subjects)} onOpenChange={() => setAdding(false)} />
      )}
      {editing && (
        <SubjectDialog
          open
          subject={editing}
          color={editing.color}
          onOpenChange={() => setEditing(null)}
        />
      )}
    </Panel>
  );
}
