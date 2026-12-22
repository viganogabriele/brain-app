import "./today.css";
import type { Collection, Today } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, CheckCheck, Activity } from "lucide-react";
import { useState } from "react";
import { collectionDotClass } from "../../lib/collections.ts";
import { cn } from "../../lib/utils.ts";
import { formatDay, relativeAge } from "../../lib/format.ts";
import { useTasks } from "../../lib/tasks.ts";
import { useAgenda } from "../../lib/queries.ts";
import { MonthCalendar, monthBounds } from "../collection/calendar.tsx";
import { ReadState } from "../collection/read-state.tsx";
import { TaskQuickAdd } from "../tasks/quick-add.tsx";
import { TaskList } from "../tasks/task-list.tsx";
import { Avatar } from "../ui/avatar.tsx";
import { fieldLabel, goesByName } from "../collection/presentation.ts";
import { EmptyState } from "../ui/empty-state.tsx";
import { OriginBadge } from "../ui/origin-badge.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import { Button } from "../ui/button.tsx";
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

/** Today's quick add: the same smart field as the Tasks page (dates, !priority, #list). */
export function QuickAdd() {
  return <TaskQuickAdd label="Quick add" />;
}

export function TodayView({ data, collections }: { data: Today; collections: Collection[] }) {
  const tasks = useTasks();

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
    timeZone: "UTC",
  }).format(new Date(`${data.today}T12:00:00Z`));

  return (
    <div data-today-page className="page-content">
      <PageHeader title="Today" description={<span data-today-date>{dateLabel}</span>} />
      <QuickAdd />
      <div data-today-overview>
        <section aria-label="Your focus" className="min-w-0 space-y-4">
          <div data-today-heading>
            <h2>{showAll ? "Everything open" : "Due now"}</h2>
            {open.length > due.length && (
              <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>
                {showAll ? "Only due now" : `Show all ${open.length}`}
              </Button>
            )}
          </div>
          <ReadState
            pending={tasks.isPending}
            error={tasks.error}
            retry={() => void tasks.refetch()}
          />
          {visible.length > 0 && <TaskList tasks={visible} today={data.today} showList />}
          {visible.length === 0 && tasks.data && (
            <EmptyState icon={CheckCheck} title="Nothing due. Enjoy your day." />
          )}
        </section>
        <section aria-label="Upcoming events" className="min-w-0 space-y-4">
          <div data-today-heading>
            <h2>Coming up</h2>
          </div>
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
                                <span data-today-event-title data-tip={entry.item.title}>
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
            <p className="text-sm text-muted-foreground">No dates in the next two weeks.</p>
          )}
        </section>
      </div>
      {(data.keepInTouch?.length || data.stale.length > 0) && (
        <div data-today-secondary>
          {data.keepInTouch?.length ? (
            <section aria-label="Keep in touch" className="min-w-0 space-y-4">
              <div data-today-heading>
                <h2>Keep in touch</h2>
              </div>
              <ul className="space-y-2">
                {data.keepInTouch.map(({ item, ageDays, tier }) => (
                  <li className="list-row" key={item.path + tier}>
                    <Link
                      className="min-w-0 flex-1 break-words hover:underline"
                      to="/items/$"
                      params={{ _splat: item.path }}
                    >
                      {item.title}
                    </Link>
                    <span className="text-sm text-muted-foreground">
                      {tier} · {ageDays}d ago
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.stale.length > 0 && (
            <section aria-label="Getting stale" className="min-w-0 space-y-4">
              <div data-today-heading>
                <h2>Getting stale</h2>
              </div>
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
                      {collection && goesByName(collection) && (
                        <Avatar
                          name={entry.item.title}
                          tone={collection.color === "white" ? "neutral" : collection.color}
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <Link
                          data-today-stale-name
                          to="/items/$"
                          params={{ _splat: entry.item.path }}
                          data-tip={entry.item.title}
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
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
      <div className="surface-panel p-2">
        <Disclosure title="Calendar">
          <TodayCalendar today={data.today} collections={collections} />
        </Disclosure>
        <Disclosure title="Recent activity">
          <div className="p-3">
            <ul data-today-activity>
              {data.recent.slice(0, 5).map((commit) => (
                <li key={commit.hash} data-today-activity-row>
                  <OriginBadge origin={commit.origin} />
                  <div className="min-w-0 flex-1">
                    <p data-today-activity-title data-tip={commit.subject}>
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
          </div>
        </Disclosure>
      </div>
    </div>
  );
}
