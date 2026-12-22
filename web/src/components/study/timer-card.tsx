import {
  phaseLength,
  timerElapsed,
  type StudyState,
  type StudySubject,
  type StudyTimer,
} from "@brain/shared";
import { Check, Pause, Play, SkipForward, Timer, X } from "lucide-react";
import { useEffect, useState } from "react";

import {
  keepTimerSettings,
  timerSettings,
  useNow,
  useTimerControls,
  type TimerSettings,
} from "../../lib/study.ts";
import { clockText, timerText } from "../../lib/study-stats.ts";
import { Ring } from "../cockpit/widgets/parts.tsx";
import { typing } from "../shell/shortcuts.tsx";
import { Button } from "../ui/button.tsx";
import { Panel, SubjectDot } from "./panel.tsx";

const PRESETS = [
  [25, 5],
  [50, 10],
  [90, 15],
] as const;

/** Space starts and pauses from anywhere on the page that is not a field or a button. */
function useSpaceKey(press: () => void) {
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || event.defaultPrevented) return;

      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;

      if (
        typing(event.target) ||
        (event.target instanceof Element &&
          event.target.closest("button, a, [role=dialog], [role=listbox], [role=menu]"))
      )
        return;
      event.preventDefault();
      press();
    };

    window.addEventListener("keydown", keydown);

    return () => window.removeEventListener("keydown", keydown);
  });
}

export function TimerCard({ state }: { state: StudyState }) {
  const controls = useTimerControls();
  const timer = state.clock.timer;
  const now = useNow(timer !== null && timer.runningSince !== null);
  const [settings, setSettings] = useState(timerSettings);
  const subjects = state.subjects.filter((subject) => !subject.archived);
  const mode = timer?.mode ?? settings.mode;
  const subjectId = timer ? timer.subjectId : settings.subjectId;
  const chosen = subjects.find((subject) => subject.id === subjectId);
  const running = timer !== null && timer.runningSince !== null;

  function choose(patch: Partial<TimerSettings>) {
    const next = { ...settings, ...patch };

    setSettings(next);
    keepTimerSettings(next);
  }

  function press() {
    if (timer) controls.toggle();
    else controls.start({ ...settings, subjectId: chosen?.id ?? null });
  }

  useSpaceKey(press);

  const view = clockView(timer, settings, now);
  const worked = timer && timer.phase === "focus" ? timerElapsed(timer, now) : 0;

  return (
    <Panel
      title="Timer"
      icon={Timer}
      area="timer"
      actions={
        <div className="study-segment" role="group" aria-label="Timer mode">
          {(["pomodoro", "stopwatch"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              disabled={timer !== null}
              onClick={() => choose({ mode: value })}
            >
              {value === "pomodoro" ? "Pomodoro" : "Stopwatch"}
            </button>
          ))}
        </div>
      }
    >
      <SubjectChips
        subjects={subjects}
        selected={chosen?.id ?? null}
        onSelect={(id) => {
          choose({ subjectId: id });

          if (timer) controls.change({ subjectId: id });
        }}
      />

      <div className="flex flex-1 flex-col items-center justify-center gap-5 py-2">
        <Ring value={view.progress} size={232} stroke={8} className="study-ring">
          <span className="flex flex-col items-center gap-2">
            <span
              role="timer"
              aria-label={`${view.label}, ${view.text}`}
              className="study-clock-face"
              data-long={view.text.length > 5 || undefined}
            >
              {view.text}
            </span>
            <span className="section-label">{view.label}</span>
          </span>
        </Ring>

        {mode === "pomodoro" && !timer && (
          <div className="study-segment" role="group" aria-label="Pomodoro length">
            {PRESETS.map(([focus, rest]) => (
              <button
                key={focus}
                type="button"
                aria-pressed={settings.focusMinutes === focus && settings.breakMinutes === rest}
                onClick={() => choose({ focusMinutes: focus, breakMinutes: rest })}
              >
                {focus} / {rest}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="lg" onClick={press}>
            {running ? <Pause /> : <Play />}
            {running ? "Pause" : timer && timer.elapsedMs > 0 ? "Resume" : "Start"}
          </Button>
          {timer?.phase === "break" && (
            <Button size="lg" variant="outline" onClick={controls.skip}>
              <SkipForward />
              Skip break
            </Button>
          )}
          {timer && worked >= 60_000 && (
            <Button size="lg" variant="soft" onClick={controls.finish}>
              <Check />
              Save {clockText(worked)}
            </Button>
          )}
          {timer && (
            <Button
              size="icon-lg"
              variant="ghost"
              aria-label={worked >= 60_000 ? "Discard without saving" : "Reset the timer"}
              data-tip={worked >= 60_000 ? "Discard without saving" : "Reset"}
              onClick={controls.discard}
            >
              <X />
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground" aria-hidden="true">
          {timer && timer.rounds > 0 && (
            <>
              {timer.rounds} {timer.rounds === 1 ? "round" : "rounds"} done
              <span className="hidden desk:inline"> · </span>
            </>
          )}
          <span className="hidden desk:inline">Space to start or pause</span>
        </p>
      </div>
    </Panel>
  );
}

function clockView(timer: StudyTimer | null, settings: TimerSettings, now: number) {
  if (!timer) {
    const stopwatch = settings.mode === "stopwatch";

    return {
      text: clockText(stopwatch ? 0 : settings.focusMinutes * 60_000),
      label: "Ready",
      progress: 0,
    };
  }

  const length = phaseLength(timer);
  const elapsed = timerElapsed(timer, now);
  const paused = timer.runningSince === null;
  const phase = timer.phase === "break" ? "Break" : "Focus";

  return {
    text: timerText(timer, now),
    label: paused ? (timer.elapsedMs ? "Paused" : "Ready for the next round") : phase,
    // A stopwatch ring goes round once an hour.
    progress: length === null ? (elapsed % 3_600_000) / 3_600_000 : elapsed / length,
  };
}

function SubjectChips({
  subjects,
  selected,
  onSelect,
}: {
  subjects: StudySubject[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  if (!subjects.length) return null;

  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Subject">
      {subjects.map((subject) => (
        <button
          key={subject.id}
          type="button"
          data-tone={subject.color}
          className="study-chip"
          aria-pressed={subject.id === selected}
          onClick={() => onSelect(subject.id === selected ? null : subject.id)}
        >
          <SubjectDot color={subject.color} />
          <span>{subject.name}</span>
        </button>
      ))}
    </div>
  );
}
