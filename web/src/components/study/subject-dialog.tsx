import { STUDY_COLORS, type StudyColor, type StudySubject } from "@brain/shared";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { useRemoveSubject, useSaveSubject } from "../../lib/study.ts";
import { parseDuration, shortMinutes } from "../../lib/study-stats.ts";
import { Button } from "../ui/button.tsx";
import { ConfirmAction } from "../ui/confirm-action.tsx";
import { DatePicker } from "../ui/date-picker.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { SubjectDot } from "./panel.tsx";

/** A weekly goal typed as hours ("6") or as a time ("6h30"). */
function weeklyGoal(text: string): number | null | "invalid" {
  const value = text.trim();

  if (!value) return null;

  if (/^\d{1,3}$/.test(value)) return Math.min(10_080, Number(value) * 60) || null;

  return parseDuration(value) ?? "invalid";
}

export function SubjectDialog({
  subject,
  color: suggested,
  open,
  onOpenChange,
}: {
  /** The subject being changed; none to add one. */
  subject?: StudySubject;
  color: StudyColor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{subject ? "Edit subject" : "New subject"}</DialogTitle>
          <DialogDescription>A course or anything you want to count hours for.</DialogDescription>
        </DialogHeader>
        <SubjectForm subject={subject} color={suggested} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function SubjectForm({
  subject,
  color: suggested,
  onDone,
}: {
  subject?: StudySubject;
  color: StudyColor;
  onDone: () => void;
}) {
  const save = useSaveSubject();
  const remove = useRemoveSubject();
  const [name, setName] = useState(subject?.name ?? "");
  const [color, setColor] = useState<StudyColor>(subject?.color ?? suggested);
  const [cfu, setCfu] = useState(subject?.cfu?.toString() ?? "");

  const [weekly, setWeekly] = useState(
    subject?.weeklyMinutes ? shortMinutes(subject.weeklyMinutes).replace(" ", "") : "",
  );

  const [exams, setExams] = useState(subject?.exams ?? []);
  const goal = weeklyGoal(weekly);

  async function submit(archived = subject?.archived ?? false) {
    if (!name.trim() || goal === "invalid") return;

    await save.mutateAsync({
      id: subject?.id,
      input: {
        name: name.trim(),
        color,
        cfu: cfu.trim() ? Math.min(60, Math.round(Number(cfu)) || 0) : null,
        weeklyMinutes: goal,
        exams,
        archived,
      },
    });
    onDone();
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label className="grid gap-1.5 text-sm font-medium">
        Name
        <Input
          autoFocus
          required
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Analysis 2"
        />
      </label>

      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Colour</legend>
        <div className="flex flex-wrap gap-1.5">
          {STUDY_COLORS.map((value) => (
            <button
              key={value}
              type="button"
              data-tone={value}
              className="study-chip"
              aria-pressed={color === value}
              aria-label={value}
              onClick={() => setColor(value)}
            >
              <SubjectDot color={value} />
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">
          Weekly goal
          <Input
            value={weekly}
            onChange={(event) => setWeekly(event.target.value)}
            placeholder="6h"
            aria-invalid={goal === "invalid"}
          />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Credits (CFU)
          <Input
            type="number"
            min={0}
            max={60}
            inputMode="numeric"
            value={cfu}
            onChange={(event) => setCfu(event.target.value)}
            placeholder="10"
          />
        </label>
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">Exam dates</legend>
        {exams.map((day, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- rows are edited in place
          <div key={index} className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <DatePicker
                label={`Exam ${index + 1}`}
                value={day}
                onChange={(next) =>
                  setExams((all) =>
                    next
                      ? all.map((value, at) => (at === index ? next : value))
                      : all.filter((_, at) => at !== index),
                  )
                }
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove exam ${index + 1}`}
              onClick={() => setExams((all) => all.filter((_, at) => at !== index))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {exams.length < 12 && (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExams((all) => [...all, new Date().toLocaleDateString("en-CA")])}
            >
              <Plus />
              Add exam date
            </Button>
          </div>
        )}
      </fieldset>

      <DialogFooter>
        {subject && (
          <>
            <ConfirmAction
              title={`Delete “${subject.name}”?`}
              description="The time recorded for it stays in your history, without a subject. Archive it instead to keep it named."
              trigger={
                <Button type="button" variant="ghost">
                  Delete
                </Button>
              }
              onConfirm={async () => {
                await remove.mutateAsync(subject.id);
                onDone();
              }}
            />
            <Button type="button" variant="outline" onClick={() => void submit(!subject.archived)}>
              {subject.archived ? "Unarchive" : "Archive"}
            </Button>
          </>
        )}
        <Button type="submit" disabled={!name.trim() || goal === "invalid" || save.isPending}>
          {subject ? "Save" : "Add subject"}
        </Button>
      </DialogFooter>
    </form>
  );
}
