import "./today.css";
import type { Collection, Today } from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CalendarDays,
  CheckCheck,
  ListChecks,
  Hourglass,
  Activity,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { collectionDotClass } from "../../lib/collections.ts";
import { cn } from "../../lib/utils.ts";
import { useChatDock } from "../../lib/chat-dock.tsx";
import { formatDay, relativeAge } from "../../lib/format.ts";
import { useTasks, useCreateTask } from "../../lib/tasks.ts";
import { useAgenda } from "../../lib/queries.ts";
import { MonthCalendar, monthBounds } from "../collection/calendar.tsx";
import { ReadState } from "../collection/read-state.tsx";
import { TaskList } from "../tasks/task-list.tsx";
import { TaskDialog } from "../tasks/task-dialog.tsx";
import { Card, CardHeader, CardContent, CardFooter } from "../ui/card.tsx";
import { StatTile } from "../ui/stat-tile.tsx";
import { SectionLabel } from "../ui/section-label.tsx";
import { IconBadge } from "../ui/icon-badge.tsx";
import { Avatar } from "../ui/avatar.tsx";
import { fieldLabel } from "../collection/presentation.ts";
import { EmptyState } from "../ui/empty-state.tsx";
import { OriginBadge } from "../ui/origin-badge.tsx";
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
    <form data-today-quick-add onSubmit={submit}>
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

  const date = new Date(`${data.today}T12:00:00Z`);

  const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(
    date,
  );

  const shortDate = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(date);

  return (
    <div data-today-page className="page-content">
      <div data-today-intro>
        <SectionLabel>Today · Your day, in view</SectionLabel>
        <PageHeader
          title={
            <>
              <span className="sr-only">Today</span>
              <span aria-hidden="true" data-today-date-title>
                <span className="text-subtle-foreground">{weekday}, </span>
                <span>{shortDate}</span>
              </span>
            </>
          }
          description={<span className="sr-only">{dateLabel}</span>}
        >
          <TaskDialog />
        </PageHeader>
      </div>
      <div data-today-stats role="region" aria-label="Day at a glance" tabIndex={0}>
        <StatTile
          eyebrow="Due now"
          value={due.length}
          icon={ListChecks}
          tone="hero"
          label={
            <>
              <strong>tasks</strong> need your attention
            </>
          }
        />
        <StatTile
          eyebrow="Upcoming"
          value={upcoming.length}
          icon={CalendarDays}
          label={
            <>
              dates on <strong>your calendar</strong>
            </>
          }
        />
        <StatTile
          eyebrow="Getting stale"
          value={data.stale.length}
          icon={Hourglass}
          tone="raised"
          label={
            <>
              {data.stale.length === 1 ? "item" : "items"} <strong>past their check-in</strong>
            </>
          }
        />
      </div>
      <div data-today-overview>
        <section aria-label="Your focus" className="grid min-w-0">
          <Card>
            <CardHeader>
              <div data-today-card-heading>
                <div className="space-y-2">
                  <SectionLabel index="01">Next actions</SectionLabel>
                  <h2 data-today-section-title>Your focus</h2>
                </div>
                <div data-today-focus-switch>
                  <Button
                    size="sm"
                    variant={!showAll ? "secondary" : "ghost"}
                    aria-pressed={!showAll}
                    onClick={() => setShowAll(false)}
                  >
                    Due now
                  </Button>
                  <Button
                    size="sm"
                    variant={showAll ? "secondary" : "ghost"}
                    aria-pressed={showAll}
                    onClick={() => setShowAll(true)}
                  >
                    All open
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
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
                  <EmptyState
                    icon={CheckCheck}
                    title={showAll ? "No open tasks" : "Nothing due right now"}
                    description={
                      showAll
                        ? "Add a next action when you need one."
                        : "Choose a task or make room for what’s next."
                    }
                  />
                )
              )}
            </CardContent>
            <CardFooter>
              <div className="flex w-full flex-col gap-4">
                <QuickAdd />
                {open.length > 0 && (
                  <div className="flex justify-end">
                    <Button asChild variant="ghost" size="sm">
                      <Link to="/tasks">
                        View all tasks
                        <ArrowUpRight aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                )}
              </div>
            </CardFooter>
          </Card>
        </section>
        <section aria-label="Upcoming events" className="grid min-w-0">
          <Card>
            <CardHeader>
              <div data-today-card-heading>
                <div className="space-y-2">
                  <SectionLabel index="02">On your calendar</SectionLabel>
                  <h2 data-today-section-title>Coming up</h2>
                </div>
                <IconBadge icon={CalendarDays} tone="muted" />
              </div>
            </CardHeader>
            <CardContent>
              {days.length ? (
                <div data-today-timeline>
                  {days.slice(0, 5).map((day) => (
                    <div key={day} data-today-timeline-day>
                      <time dateTime={day} data-today-date-chip aria-hidden="true">
                        <span>
                          {new Intl.DateTimeFormat("en-GB", {
                            month: "short",
                            timeZone: "UTC",
                          }).format(new Date(`${day}T12:00:00Z`))}
                        </span>
                        <strong>{Number(day.slice(8, 10))}</strong>
                      </time>
                      <div className="min-w-0">
                        <h3 data-today-timeline-label>{formatDay(day, data.today)}</h3>
                        <ul className="space-y-1">
                          {upcoming.flatMap((entry) => {
                            if (entry.day !== day) return [];

                            const collection = collections.find(
                              (candidate) => candidate.name === entry.item.collection,
                            );

                            return [
                              <li key={`${entry.item.path}:${entry.field}`}>
                                <Link
                                  data-today-event-row
                                  className="list-row"
                                  to="/items/$"
                                  params={{ _splat: entry.item.path }}
                                >
                                  <span className="min-w-0 flex-1">
                                    <span data-today-event-title title={entry.item.title}>
                                      {entry.item.title}
                                    </span>
                                    <span className="mt-2 flex items-center gap-2 text-xs text-subtle-foreground">
                                      <span
                                        className={cn(
                                          "size-1.5 shrink-0 rounded-full",
                                          collectionDotClass[collection?.color ?? "white"],
                                        )}
                                      />
                                      <span className="truncate">{collection?.label}</span>
                                    </span>
                                  </span>
                                  <ArrowUpRight
                                    aria-hidden="true"
                                    className="size-4 shrink-0 text-muted-foreground"
                                  />
                                </Link>
                              </li>,
                            ];
                          })}
                        </ul>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={CalendarDays}
                  title="No upcoming dates. Your calendar is clear."
                />
              )}
            </CardContent>
          </Card>
        </section>
      </div>
      <div data-today-secondary>
        <section className="grid min-w-0" aria-label="Getting stale">
          <Card>
            <CardHeader>
              <div data-today-card-heading>
                <div className="space-y-2">
                  <SectionLabel index="03">Needs attention</SectionLabel>
                  <h2 data-today-section-title>Getting stale</h2>
                </div>
                <IconBadge icon={Hourglass} tone="muted" />
              </div>
            </CardHeader>
            <CardContent>
              {data.stale.length ? (
                <ul className="space-y-2">
                  {data.stale.slice(0, 5).map((entry) => {
                    const collection = collections.find(
                      (candidate) => candidate.name === entry.item.collection,
                    );

                    return (
                      <li
                        key={`${entry.item.path}:${entry.field}`}
                        data-today-stale-row
                        className="list-row"
                      >
                        <Avatar
                          name={entry.item.title}
                          tone={
                            !collection || collection.color === "white"
                              ? "neutral"
                              : collection.color
                          }
                        />
                        <div className="min-w-0 flex-1">
                          <Link
                            data-today-stale-name
                            to="/items/$"
                            params={{ _splat: entry.item.path }}
                            title={entry.item.title}
                          >
                            {entry.item.title}
                          </Link>
                          <p className="mt-1 text-xs text-subtle-foreground">
                            {fieldLabel(entry.field)}{" "}
                            {relativeAge(entry.date, data.today).toLowerCase()}
                            {collection && (
                              <span className="text-muted-foreground"> · {collection.label}</span>
                            )}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`Ask about ${entry.item.title}`}
                          onClick={() => {
                            chat.prefill(
                              `[[${entry.item.slug}]] is getting stale (${fieldLabel(entry.field)}: ${entry.date}). What should I do next?`,
                              [entry.item.path],
                            );
                            chat.open();

                            if (window.matchMedia?.("(max-width:767px)").matches)
                              void navigate({ to: "/chat" });
                          }}
                        >
                          Ask
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState icon={Hourglass} title="Nothing is getting stale." />
              )}
            </CardContent>
          </Card>
        </section>
        <section className="grid min-w-0" aria-label="Workspace activity">
          <Card variant="glass">
            <CardHeader>
              <div data-today-card-heading>
                <div className="space-y-2">
                  <SectionLabel index="04">Workspace</SectionLabel>
                  <h2 data-today-section-title>Recent activity</h2>
                </div>
                <Link data-today-review-link to="/problems">
                  {data.problemCount} to review
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              <ul data-today-activity>
                {data.recent.slice(0, 5).map((commit) => (
                  <li key={commit.hash} data-today-activity-row>
                    <OriginBadge origin={commit.origin} />
                    <div className="min-w-0 flex-1">
                      <p data-today-activity-title title={commit.subject}>
                        {commit.subject}
                      </p>
                      <time
                        dateTime={commit.date}
                        className="mt-1 block text-xs text-subtle-foreground"
                      >
                        {relativeAge(commit.date.slice(0, 10), data.today)}
                      </time>
                    </div>
                    {commit.undoable && (
                      <UndoButton commit={commit.hash} label={`Undo ${commit.subject}`} />
                    )}
                  </li>
                ))}
              </ul>
              {!data.recent.length && <EmptyState icon={Activity} title="No recent changes." />}
            </CardContent>
          </Card>
        </section>
      </div>
      <div className="surface-panel p-4">
        <Disclosure title="Calendar">
          <TodayCalendar today={data.today} collections={collections} />
        </Disclosure>
      </div>
    </div>
  );
}
