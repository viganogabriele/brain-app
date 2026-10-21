import type { Collection, Today } from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { useChatDock } from "../../lib/chat-dock.tsx";
import { collectionDotClass } from "../../lib/collections.ts";
import { formatDay, relativeAge } from "../../lib/format.ts";
import { useCreateItem } from "../../lib/ops.ts";
import { useAgenda } from "../../lib/queries.ts";
import { MonthCalendar, monthBounds } from "../collection/calendar.tsx";
import { ItemTitle } from "../collection/item-card.tsx";
import { ReadState } from "../collection/read-state.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";
import { UndoButton } from "../edit/undo-button.tsx";
import { Badge } from "../ui/badge.tsx";

function TodayCalendar({ today, collections }: { today: string; collections: Collection[] }) {
  const [month, setMonth] = useState(today);
  const { first, last } = monthBounds(month);
  const query = useAgenda(first, last);

  return (
    <div className="hidden md:block">
      <ReadState
        pending={query.isPending}
        error={query.error}
        retry={() => {
          void query.refetch();
        }}
      />
      {query.data && (
        <MonthCalendar
          month={month}
          onMonth={setMonth}
          today={today}
          entries={query.data}
          collections={collections}
        />
      )}
    </div>
  );
}

export function QuickAdd({
  collection,
  onOpen,
}: {
  collection: Collection;
  onOpen: (path: string) => void;
}) {
  const [title, setTitle] = useState("");
  const create = useCreateItem();
  const titleField = collection.titleField ?? "title";

  function submit(event: FormEvent) {
    event.preventDefault();

    const text = title.trim();

    if (text === "" || create.isPending) return;

    create.mutate(
      { collection: collection.name, fields: { [titleField]: text } },
      {
        onSuccess: (result) => {
          setTitle("");
          const path = result.path;

          toast.success(`Added ${text}`, {
            action: path
              ? {
                  label: "Open",
                  onClick: () => onOpen(path),
                }
              : undefined,
          });
        },
      },
    );
  }

  return (
    <form className="flex items-center gap-2" onSubmit={submit}>
      <input
        type="text"
        className="min-h-11 w-full rounded-md border border-input bg-muted px-3 text-sm"
        aria-label="Quick add"
        aria-busy={create.isPending}
        placeholder="Add a task…"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <button
        type="submit"
        className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        disabled={create.isPending || title.trim() === ""}
      >
        Add
      </button>
    </form>
  );
}

export function TodayView({ data, collections }: { data: Today; collections: Collection[] }) {
  const chat = useChatDock();
  const navigate = useNavigate();

  const entries = data.agenda
    .filter((entry) => !entry.done)
    .toSorted((a, b) => Number(b.overdue) - Number(a.overdue) || a.day.localeCompare(b.day));

  const days = [...new Set(entries.map((entry) => entry.day))];
  const quickAdd = collections.find((candidate) => candidate.name === data.quickAddCollection);

  const dateLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${data.today}T12:00:00Z`));

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm text-muted-foreground">{dateLabel}</p>
          <h1 className="text-2xl font-semibold tracking-tight">Today</h1>
        </div>
      </header>
      <div className="grid gap-3 lg:grid-cols-3">
        <section
          aria-label="Due and upcoming"
          className="space-y-3 rounded-lg border bg-card p-4 lg:col-span-2 lg:row-span-2"
        >
          <h2 className="font-semibold">Due and upcoming</h2>
          {days.map((day) => (
            <section key={day} aria-label={day}>
              <h3
                className={
                  day < data.today
                    ? "text-sm font-semibold text-warning"
                    : "text-sm font-semibold text-subtle-foreground"
                }
              >
                {day < data.today
                  ? `Overdue · ${formatDay(day, data.today)}`
                  : formatDay(day, data.today)}
              </h3>
              <ul>
                {entries.flatMap((entry) => {
                  if (entry.day !== day) return [];

                  const collection = collections.find(
                    (candidate) => candidate.name === entry.item.collection,
                  );

                  return [
                    <li
                      key={`${entry.item.path}:${entry.field}`}
                      className="flex min-h-11 items-center gap-2 border-b py-1"
                    >
                      {collection?.doneField && (
                        <TaskCheckbox
                          item={entry.item}
                          field={collection.doneField}
                          checked={entry.done}
                          label={`Done: ${entry.item.title}`}
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={`size-2 shrink-0 rounded-full ${collectionDotClass[collection?.color ?? "white"]}`}
                      />
                      <div>
                        <ItemTitle item={entry.item} />
                        <p className="text-xs text-muted-foreground">
                          {collection?.label}
                          <span className="ml-2 font-mono">{entry.field}</span>
                        </p>
                      </div>
                    </li>,
                  ];
                })}
              </ul>
            </section>
          ))}
          {entries.length === 0 && (
            <p className="text-sm text-muted-foreground">Nothing due or upcoming.</p>
          )}
          {quickAdd && (
            <QuickAdd
              collection={quickAdd}
              onOpen={(path) => void navigate({ to: "/items/$", params: { _splat: path } })}
            />
          )}
        </section>
        <section aria-label="Getting stale" className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">Getting stale</h2>
          <ul>
            {data.stale
              .toSorted((a, b) => b.ageDays - a.ageDays)
              .slice(0, 5)
              .map((entry) => (
                <li
                  key={`${entry.item.path}:${entry.field}`}
                  className="flex items-center justify-between gap-2 border-b py-1"
                >
                  <div>
                    <ItemTitle item={entry.item} />
                    <p className="text-sm text-muted-foreground">
                      <time dateTime={entry.date} title={entry.date}>
                        {relativeAge(entry.date, data.today)}
                      </time>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 aria-pressed:bg-muted disabled:opacity-50"
                    onClick={() =>
                      chat.prefill(`Draft a message to [[${entry.item.slug}]]`, [entry.item.path])
                    }
                  >
                    Ask
                  </button>
                </li>
              ))}
          </ul>
          {data.stale.length === 0 && (
            <p className="text-sm text-muted-foreground">Nothing getting stale.</p>
          )}
        </section>
        <section className="flex items-center justify-between gap-4 rounded-lg border bg-card p-4">
          <div>
            <h2 className="font-semibold">Vault health</h2>
            <p className="text-sm text-muted-foreground">Problems to review</p>
          </div>
          <Link
            to="/problems"
            aria-label={`${data.problemCount} problems`}
            className="inline-flex min-h-11 items-center font-mono text-3xl text-warning hover:underline"
          >
            {data.problemCount}
          </Link>
        </section>
        <section
          aria-label="Recent changes"
          className="space-y-3 rounded-lg border bg-card p-4 lg:col-span-3"
        >
          <h2 className="font-semibold">Recent changes</h2>
          <ul className="space-y-3">
            {data.recent.slice(0, 10).map((commit) => (
              <li key={commit.hash} className="space-y-1 border-b pb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{commit.origin}</Badge>
                  <span>{commit.subject}</span>
                </div>
                {commit.files.length > 4 ? (
                  <details className="font-mono text-xs text-subtle-foreground">
                    <summary className="min-h-11 cursor-pointer py-3">
                      {commit.files.length} files
                    </summary>
                    <ul className="space-y-1">
                      {commit.files.map((file) => (
                        <li key={file}>{file}</li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <ul className="font-mono text-xs text-subtle-foreground">
                    {commit.files.map((file) => (
                      <li key={file}>{file}</li>
                    ))}
                  </ul>
                )}
                <div className="flex items-center justify-between">
                  <time
                    dateTime={commit.date}
                    title={commit.date}
                    className="text-sm text-muted-foreground"
                  >
                    {relativeAge(commit.date.slice(0, 10), data.today)}
                  </time>
                  {commit.undoable && (
                    <UndoButton commit={commit.hash} label={`Undo ${commit.subject}`} />
                  )}
                </div>
              </li>
            ))}
          </ul>
          {data.recent.length === 0 && (
            <p className="text-sm text-muted-foreground">No recent changes.</p>
          )}
        </section>
      </div>
      <TodayCalendar today={data.today} collections={collections} />
    </div>
  );
}
