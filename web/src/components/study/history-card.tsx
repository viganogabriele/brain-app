import { type StudySession, type StudyState } from "@brain/shared";
import { History, Hourglass, PenLine, Timer, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useRemoveSession, useSaveSession } from "../../lib/study.ts";
import { formatMinutes } from "../../lib/study-stats.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog.tsx";
import { dayLabel } from "./format.ts";
import { Panel, SubjectDot } from "./panel.tsx";
import { SessionForm } from "./session-form.tsx";

const MODES = {
  pomodoro: { icon: Timer, label: "Pomodoro" },
  stopwatch: { icon: Hourglass, label: "Stopwatch" },
  manual: { icon: PenLine, label: "Added by hand" },
} as const;

const STEP = 7;

export function HistoryCard({ state }: { state: StudyState }) {
  const remove = useRemoveSession();
  const restore = useSaveSession();
  const [editing, setEditing] = useState<StudySession | null>(null);
  const [limit, setLimit] = useState(STEP);
  const subjects = new Map(state.subjects.map((subject) => [subject.id, subject]));
  const days = [...new Set(state.sessions.map((session) => session.day))];

  async function erase(session: StudySession) {
    await remove.mutateAsync(session.id);
    const { id: _, createdAt: __, ...input } = session;

    toast(`Removed ${formatMinutes(session.minutes)}`, {
      action: { label: "Undo", onClick: () => restore.mutate({ input }) },
    });
  }

  return (
    <Panel title="History" icon={History} area="history">
      {days.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">
          Every round you finish and every hour you add shows up here.
        </p>
      ) : (
        <div className="flex flex-col gap-5" data-study-history>
          {days.slice(0, limit).map((day) => {
            const rows = state.sessions.filter((session) => session.day === day);
            const total = rows.reduce((sum, session) => sum + session.minutes, 0);

            return (
              <section key={day} aria-label={dayLabel(day, state.today)}>
                <h3 className="flex items-baseline justify-between gap-3 pb-1">
                  <span className="section-label">{dayLabel(day, state.today)}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {formatMinutes(total)}
                  </span>
                </h3>
                <ul>
                  {rows.map((session) => {
                    const subject = session.subjectId ? subjects.get(session.subjectId) : undefined;
                    const mode = MODES[session.mode];
                    const name = subject?.name ?? "No subject";

                    return (
                      <li key={session.id} className="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          className="study-entry"
                          aria-label={`Edit ${formatMinutes(session.minutes)} of ${name}`}
                          onClick={() => setEditing(session)}
                        >
                          <SubjectDot color={subject?.color} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm">{name}</span>
                            {session.note && (
                              <span className="block truncate text-xs text-muted-foreground">
                                {session.note}
                              </span>
                            )}
                          </span>
                          <span data-tip={mode.label} className="text-muted-foreground">
                            <mode.icon aria-hidden="true" className="size-3.5" />
                          </span>
                          <span className="min-w-20 text-right text-sm tabular-nums">
                            {formatMinutes(session.minutes)}
                          </span>
                        </button>
                        <span className="flex max-sm:hidden">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Delete ${formatMinutes(session.minutes)} of ${name}`}
                            data-tip="Delete"
                            onClick={() => void erase(session)}
                          >
                            <Trash2 />
                          </Button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
          {days.length > limit && (
            <div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLimit((value) => value + STEP * 2)}
              >
                Show older days
              </Button>
            </div>
          )}
        </div>
      )}
      {editing && (
        <Dialog open onOpenChange={() => setEditing(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit time</DialogTitle>
            </DialogHeader>
            <SessionForm
              state={state}
              session={editing}
              submitLabel="Save"
              onDone={() => setEditing(null)}
            />
            <div className="flex justify-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditing(null);
                  void erase(editing);
                }}
              >
                <Trash2 />
                Delete
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Panel>
  );
}
