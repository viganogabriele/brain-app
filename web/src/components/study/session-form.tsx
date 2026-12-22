import { type StudyState, type StudySession } from "@brain/shared";
import { useState } from "react";

import { useSaveSession } from "../../lib/study.ts";
import { formatMinutes, parseDuration, shortMinutes } from "../../lib/study-stats.ts";
import { Button } from "../ui/button.tsx";
import { DatePicker } from "../ui/date-picker.tsx";
import { Input } from "../ui/input.tsx";
import { SelectField } from "../ui/select-field.tsx";

const QUICK = [25, 50, 60, 90, 120];

/** Time written down by hand: a new entry, or a change to one. */
export function SessionForm({
  state,
  session,
  submitLabel = "Add time",
  onDone,
}: {
  state: StudyState;
  session?: StudySession;
  submitLabel?: string;
  onDone?: () => void;
}) {
  const save = useSaveSession();
  const [subjectId, setSubjectId] = useState(session?.subjectId ?? "");

  const [duration, setDuration] = useState(
    session ? shortMinutes(session.minutes).replace(" ", "") : "",
  );

  // Null follows today, so a page left open overnight logs on the right day.
  const [day, setDay] = useState<string | null>(session?.day ?? null);
  const [note, setNote] = useState(session?.note ?? "");
  const minutes = parseDuration(duration);

  const options = [
    { value: "", label: "No subject" },
    ...state.subjects
      .filter((subject) => !subject.archived || subject.id === subjectId)
      .map((subject) => ({ value: subject.id, label: subject.name })),
  ];

  async function submit() {
    if (minutes === null) return;

    await save.mutateAsync({
      id: session?.id,
      input: {
        subjectId: subjectId || null,
        day: day ?? state.today,
        minutes,
        mode: session?.mode ?? "manual",
        note: note.trim(),
      },
    });

    if (!session) {
      setDuration("");
      setNote("");
      setDay(null);
    }

    onDone?.();
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-1.5">
        <Input
          aria-label="Time studied"
          aria-describedby="study-duration-hint"
          aria-invalid={duration.trim() !== "" && minutes === null}
          placeholder="Time, like 45 or 1h30"
          inputMode="text"
          value={duration}
          onChange={(event) => setDuration(event.target.value)}
        />
        <p id="study-duration-hint" className="px-1 text-xs text-muted-foreground">
          {minutes !== null
            ? formatMinutes(minutes)
            : duration.trim()
              ? "Write minutes (45) or hours (1h30, 1:30, 1.5h)."
              : "Minutes, or hours as 1h30."}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick times">
        {QUICK.map((value) => (
          <button
            key={value}
            type="button"
            className="study-chip"
            aria-pressed={minutes === value}
            onClick={() => setDuration(shortMinutes(value).replace(" ", ""))}
          >
            <span>{shortMinutes(value)}</span>
          </button>
        ))}
      </div>
      <SelectField label="Subject" value={subjectId} options={options} onChange={setSubjectId} />
      <DatePicker
        label="Day"
        value={day ?? state.today}
        onChange={(next) => setDay(next || null)}
      />
      <Input
        aria-label="Note"
        placeholder="What you worked on (optional)"
        maxLength={500}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <Button type="submit" disabled={minutes === null || save.isPending}>
        {submitLabel}
      </Button>
    </form>
  );
}
