import "./today.css";
import type { Collection, Today } from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, CalendarDays, CheckCheck, ListChecks, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useChatDock } from "../../lib/chat-dock.tsx";
import { formatDay, relativeAge } from "../../lib/format.ts";
import { useTasks, useCreateTask } from "../../lib/tasks.ts";
import { useAgenda } from "../../lib/queries.ts";
import { MonthCalendar, monthBounds } from "../collection/calendar.tsx";
import { ReadState } from "../collection/read-state.tsx";
import { TaskList } from "../tasks/task-list.tsx";
import { TaskDialog } from "../tasks/task-dialog.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { Disclosure } from "../ui/disclosure.tsx";
import { UndoButton } from "../edit/undo-button.tsx";

function TodayCalendar({ today, collections }: { today: string; collections: Collection[] }) {
  const [month, setMonth] = useState(today);
  const { first, last } = monthBounds(month);
  const query = useAgenda(first, last);

  const entries =
    query.data?.filter(
      (entry) =>
        !collections.find((collection) => collection.name === entry.item.collection)?.doneField,
    ) ?? [];

  return (
    <div className="min-w-0 pt-4">
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && (
        <MonthCalendar
          month={month}
          onMonth={setMonth}
          today={today}
          entries={entries}
          collections={collections}
        />
      )}
    </div>
  );
}

export function QuickAdd() {
  const [title, setTitle] = useState("");
  const create = useCreateTask();

  function submit(event: FormEvent) {
    event.preventDefault();

    if (!title.trim() || create.isPending) return;
    create.mutate(
      { title: title.trim(), notes: "", due: null, priority: "normal", listId: null },
      { onSuccess: () => setTitle("") },
    );
  }

  return (
    <form className="flex items-center gap-3" onSubmit={submit}>
      <Input
        aria-label="Quick add"
        placeholder="Add a task…"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        disabled={create.isPending}
        maxLength={500}
      />
      <Button type="submit" variant="outline" disabled={create.isPending || !title.trim()}>
        {create.isPending ? "Adding…" : "Add"}
      </Button>
    </form>
  );
}

export function TodayView({ data, collections }: { data: Today; collections: Collection[] }) {
  const tasks = useTasks();
  const chat = useChatDock();
  const navigate = useNavigate();
  const [showAll, setShowAll] = useState(false);
  const open = tasks.data?.filter((task) => !task.done) ?? [];
  const due = open.filter((task) => task.due && task.due <= data.today);
  const visible = showAll ? open : due;

  const upcoming = data.agenda.filter(
    (entry) =>
      !collections.find((collection) => collection.name === entry.item.collection)?.doneField &&
      !entry.done &&
      entry.day >= data.today,
  );

  const days = [...new Set(upcoming.map((entry) => entry.day))];

  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${data.today}T12:00:00Z`));

  return (
    <div data-today-page className="page-content">
      <PageHeader title="Today" description={dateLabel}>
        <TaskDialog />
      </PageHeader>
      <div className="today-summary">
        <div>
          <ListChecks aria-hidden="true" className="size-4 text-primary" />
          <strong>{due.length}</strong>
          <span>Due now</span>
        </div>
        <div>
          <CalendarDays aria-hidden="true" className="size-4 text-primary" />
          <strong>{upcoming.length}</strong>
          <span>Upcoming</span>
        </div>
        <div>
          <Users aria-hidden="true" className="size-4 text-primary" />
          <strong>{data.stale.length}</strong>
          <span>To reconnect</span>
        </div>
      </div>
      <div data-today-overview>
        <section aria-label="Your focus" className="today-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Next actions</p>
              <h2 className="text-lg font-semibold">Your focus</h2>
            </div>
            <div className="segmented-control">
              <Button variant="ghost" aria-pressed={!showAll} onClick={() => setShowAll(false)}>
                Due now
              </Button>
              <Button variant="ghost" aria-pressed={showAll} onClick={() => setShowAll(true)}>
                All open
              </Button>
            </div>
          </div>
          <ReadState
            pending={tasks.isPending}
            error={tasks.error}
            retry={() => void tasks.refetch()}
          />
          {visible.length ? (
            <TaskList tasks={visible.slice(0, 8)} today={data.today} />
          ) : (
            !tasks.isPending &&
            !tasks.isError && (
              <div className="focus-empty">
                <CheckCheck aria-hidden="true" className="size-6 text-primary" />
                <div>
                  <p className="font-medium">
                    {showAll ? "No open tasks" : "Nothing due right now"}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {showAll
                      ? "Add a next action when you need one."
                      : "Choose a task or make room for what’s next."}
                  </p>
                </div>
              </div>
            )
          )}
          <QuickAdd />
          {open.length > 0 && (
            <Button asChild variant="ghost">
              <Link to="/tasks">
                View all tasks
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
          )}
        </section>
        <section aria-label="Upcoming events" className="today-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">On your calendar</p>
              <h2 className="text-lg font-semibold">Coming up</h2>
            </div>
            <CalendarDays aria-hidden="true" className="size-5 text-muted-foreground" />
          </div>
          {days.length ? (
            days.slice(0, 5).map((day) => (
              <div key={day} className="space-y-3">
                <h3 className="text-xs font-medium text-muted-foreground">
                  {formatDay(day, data.today)}
                </h3>
                <ul className="space-y-2">
                  {upcoming.flatMap((entry) =>
                    entry.day === day
                      ? [
                          <li key={`${entry.item.path}:${entry.field}`}>
                            <Link
                              className="upcoming-row"
                              to="/items/$"
                              params={{ _splat: entry.item.path }}
                            >
                              <span className="min-w-0">
                                <span className="block break-words font-medium">
                                  {entry.item.title}
                                </span>
                                <span className="mt-1 block text-xs text-muted-foreground">
                                  {
                                    collections.find(
                                      (collection) => collection.name === entry.item.collection,
                                    )?.label
                                  }
                                </span>
                              </span>
                              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
                            </Link>
                          </li>,
                        ]
                      : [],
                  )}
                </ul>
              </div>
            ))
          ) : (
            <p className="py-5 text-sm text-muted-foreground">
              No upcoming dates. Your calendar is clear.
            </p>
          )}
        </section>
      </div>
      <div data-today-secondary>
        <section className="today-panel" aria-label="Reconnect">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Keep in touch</p>
              <h2 className="text-lg font-semibold">Reconnect</h2>
            </div>
            <Users aria-hidden="true" className="size-5 text-muted-foreground" />
          </div>
          {data.stale.length ? (
            <ul className="divide-y">
              {data.stale.slice(0, 4).map((entry) => (
                <li
                  key={`${entry.item.path}:${entry.field}`}
                  className="flex min-w-0 items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      className="block break-words font-medium hover:text-primary"
                      to="/items/$"
                      params={{ _splat: entry.item.path }}
                    >
                      {entry.item.title}
                    </Link>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Last connected {relativeAge(entry.date, data.today).toLowerCase()}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      chat.prefill(`Draft a message to [[${entry.item.slug}]]`, [entry.item.path]);
                      chat.open();

                      if (window.matchMedia?.("(max-width:767px)").matches)
                        void navigate({ to: "/chat" });
                    }}
                  >
                    Draft message
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No follow-ups waiting.</p>
          )}
        </section>
        <section className="today-panel" aria-label="Workspace activity">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Workspace</p>
              <h2 className="text-lg font-semibold">Recent activity</h2>
            </div>
            <Link className="text-sm text-muted-foreground hover:text-foreground" to="/problems">
              {data.problemCount} to review
            </Link>
          </div>
          <ul className="space-y-4">
            {data.recent.slice(0, 3).map((commit) => (
              <li key={commit.hash} className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words text-sm">{commit.subject}</p>
                  <time dateTime={commit.date} className="mt-1 block text-xs text-muted-foreground">
                    {relativeAge(commit.date.slice(0, 10), data.today)}
                  </time>
                </div>
                {commit.undoable && (
                  <UndoButton commit={commit.hash} label={`Undo ${commit.subject}`} />
                )}
              </li>
            ))}
          </ul>
          {!data.recent.length && (
            <p className="text-sm text-muted-foreground">No recent changes.</p>
          )}
        </section>
      </div>
      <div className="rounded-lg border bg-card p-4">
        <Disclosure title="Calendar">
          <TodayCalendar today={data.today} collections={collections} />
        </Disclosure>
      </div>
    </div>
  );
}
