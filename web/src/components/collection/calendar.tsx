import {
  addDays,
  parseVaultDate,
  type AgendaEntry,
  type Collection,
  type ItemSummary,
} from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { collectionTextClass } from "../../lib/collections.ts";
import { isText } from "../fields/field-value-view.tsx";

function formatDayForWeek(day: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}

export function monthBounds(month: string) {
  const first = `${month.slice(0, 7)}-01`;
  const next = new Date(`${first}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);

  return { first, last: addDays(next.toISOString().slice(0, 10), -1) };
}

function moveMonth(month: string, delta: number) {
  const date = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);

  return date.toISOString().slice(0, 10);
}

export function MonthCalendar({
  month,
  onMonth,
  today,
  entries,
  collections,
}: {
  month: string;
  onMonth: (month: string) => void;
  today: string;
  entries: AgendaEntry[];
  collections: Collection[];
}) {
  const [weekDay, setWeekDay] = useState(today);
  const { first, last } = monthBounds(month);
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -offset);
  const length = Math.ceil((offset + Number(last.slice(-2))) / 7) * 7;

  const weeks = Array.from({ length: length / 7 }, (_, week) =>
    Array.from({ length: 7 }, (_day, day) => addDays(start, week * 7 + day)),
  );

  const selectedDay = weekDay >= first && weekDay <= last ? weekDay : first;
  const activeWeek = weeks.find((week) => week.includes(selectedDay))?.[0] ?? start;

  function changeWeek(delta: number) {
    const next = addDays(activeWeek, delta * 7);
    setWeekDay(next);

    if (next < first || next > last) onMonth(next);
  }

  const label = new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${first}T00:00:00Z`));

  const valid = entries.filter(
    (entry) => parseVaultDate(entry.day)?.day != null && entry.day >= first && entry.day <= last,
  );

  return (
    <section aria-label="Calendar" className="space-y-3 rounded-lg border bg-card p-3">
      <div className="hidden flex-wrap items-center justify-between gap-2 md:flex">
        <h2 className="font-semibold">{label}</h2>
        <div className="flex gap-1">
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 aria-pressed:bg-muted disabled:opacity-50"
            aria-label="Previous month"
            onClick={() => onMonth(moveMonth(first, -1))}
          >
            ‹
          </button>
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 aria-pressed:bg-muted disabled:opacity-50"
            onClick={() => {
              setWeekDay(today);
              onMonth(today);
            }}
          >
            Today
          </button>
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 aria-pressed:bg-muted disabled:opacity-50"
            aria-label="Next month"
            onClick={() => onMonth(moveMonth(first, 1))}
          >
            ›
          </button>
        </div>
      </div>
      <div className="hidden grid-cols-7 gap-1 text-center text-sm text-subtle-foreground md:grid">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 md:hidden">
        <button
          type="button"
          className="min-h-11 min-w-11 rounded-md border px-3"
          aria-label="Previous week"
          onClick={() => changeWeek(-1)}
        >
          ‹
        </button>
        <p className="text-center text-sm text-subtle-foreground">
          Week of {formatDayForWeek(activeWeek)}
        </p>
        <button
          type="button"
          className="min-h-11 min-w-11 rounded-md border px-3"
          aria-label="Next week"
          onClick={() => changeWeek(1)}
        >
          ›
        </button>
        <button
          type="button"
          className="min-h-11 min-w-11 rounded-md border px-3 text-sm"
          onClick={() => {
            setWeekDay(today);
            onMonth(today);
          }}
        >
          Today
        </button>
      </div>
      {weeks.map((week) => (
        <div
          key={week[0]}
          className={
            week[0] === activeWeek
              ? "space-y-1 md:grid md:grid-cols-7 md:gap-1 md:space-y-0"
              : "hidden md:grid md:grid-cols-7 md:gap-1"
          }
          aria-label={`Week of ${week[0]}`}
        >
          {week.map((day) => (
            <div
              key={day}
              data-day={day}
              className={
                day < first || day > last
                  ? "hidden rounded-md border p-2 text-muted-foreground md:block md:min-h-24"
                  : "min-h-11 rounded-md border p-2 md:min-h-24"
              }
            >
              <time
                dateTime={day}
                className={
                  day === today
                    ? "font-mono text-sm font-semibold text-primary"
                    : "font-mono text-sm text-subtle-foreground"
                }
              >
                <span className="md:hidden">
                  {new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(
                    new Date(`${day}T00:00:00Z`),
                  )}{" "}
                </span>
                {Number(day.slice(-2))}
              </time>
              {valid.flatMap((entry) => {
                if (entry.day !== day) return [];

                const collection = collections.find(
                  (candidate) => candidate.name === entry.item.collection,
                );

                return [
                  <Link
                    key={`${entry.item.path}:${entry.field}`}
                    className={`mt-1 flex min-h-11 items-center rounded-md bg-muted px-1 text-sm hover:underline ${collectionTextClass[collection?.color ?? "white"]}`}
                    to="/items/$"
                    params={{ _splat: entry.item.path }}
                  >
                    {entry.item.title}
                  </Link>,
                ];
              })}
            </div>
          ))}
        </div>
      ))}
      {valid.length === 0 && (
        <p className="text-sm text-muted-foreground">No dated items this month.</p>
      )}
    </section>
  );
}

export function CollectionCalendar({
  collection,
  items,
  field,
  today,
}: {
  collection: Collection;
  items: ItemSummary[];
  field: string;
  today: string;
}) {
  const [month, setMonth] = useState(today);

  const entries = items.flatMap((item) => {
    const value = item.fields[field];

    if (!isText(value) || parseVaultDate(value)?.day == null) return [];

    return [{ item, field, day: value, overdue: false, done: false }];
  });

  return (
    <MonthCalendar
      month={month}
      onMonth={setMonth}
      today={today}
      entries={entries}
      collections={[collection]}
    />
  );
}
