import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  addDays,
  parseVaultDate,
  type AgendaEntry,
  type Collection,
  type ItemSummary,
} from "@brain/shared";
import {
  DndContext,
  DragOverlay,
  useDraggable,
  useDroppable,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import "./collection.css";
import { DatePicker } from "../ui/date-picker.tsx";
import { Button } from "../ui/button.tsx";
import { collectionTextClass } from "../../lib/collections.ts";
import { calendarSteps, detectCollision, useFieldMove, useDragSensors } from "../edit/dnd.ts";
import { isText } from "../fields/field-value-view.tsx";

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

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

const instructions =
  "Press space to pick up an item, the arrow keys to choose a day, space to drop it and escape to cancel.";

const chipClass =
  "mt-1 flex min-h-11 min-w-0 flex-1 items-center overflow-hidden rounded-full bg-muted px-3 text-left text-sm hover:bg-accent hover:underline";

function DayCell({
  day,
  className,
  outside,
  children,
}: {
  day: string;
  className: string;
  outside: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: day, disabled: outside });

  return (
    <div
      ref={setNodeRef}
      data-day={day}
      data-outside={outside}
      className={isOver ? `${className} ring-2 ring-ring` : className}
    >
      {children}
    </div>
  );
}

function CalendarChip({
  entry,
  collection,
  pending,
  onMove,
}: {
  entry: AgendaEntry;
  collection?: Collection;
  pending: boolean;
  onMove: (day: string) => void;
}) {
  const [moving, setMoving] = useState(false);
  const color = collectionTextClass[collection?.color ?? "white"];

  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: `${entry.item.path}:${entry.field}`,
    disabled: entry.item.readonly || pending,
    data: { origin: entry.day },
  });

  return (
    <div
      ref={setNodeRef}
      aria-busy={pending}
      className={isDragging ? "opacity-40" : pending ? "opacity-70" : undefined}
    >
      <div className="flex items-center gap-1">
        <Link
          ref={setActivatorNodeRef}
          {...listeners}
          aria-roledescription={
            entry.item.readonly ? undefined : attributes["aria-roledescription"]
          }
          aria-describedby={entry.item.readonly ? undefined : attributes["aria-describedby"]}
          draggable={false}
          data-calendar-event
          className={`${chipClass} ${color}`}
          to="/items/$"
          params={{ _splat: entry.item.path }}
        >
          <span className="truncate">{entry.item.title}</span>
        </Link>
        {!entry.item.readonly && (
          <span className="mt-1 md:hidden">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              aria-label={`Move ${entry.item.title} to…`}
              onClick={() => setMoving(!moving)}
            >
              Move to…
            </Button>
          </span>
        )}
      </div>
      {moving && (
        <div className="mt-2 md:hidden">
          <DatePicker
            label={`New date for ${entry.item.title}`}
            value={entry.day}
            onChange={(day) => {
              if (day && day !== entry.day) {
                setMoving(false);
                onMove(day);
              }
            }}
          />
        </div>
      )}
    </div>
  );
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
  const { move, isPending } = useFieldMove();
  const [dragging, setDragging] = useState<AgendaEntry | null>(null);

  const sensors = useDragSensors(calendarSteps);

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

  const [moves, setMoves] = useState<Record<string, string>>({});

  const valid = entries
    .map((entry) => {
      const day = moves[`${entry.item.path}:${entry.field}`];

      return day ? { ...entry, day } : entry;
    })
    .filter(
      (entry) => parseVaultDate(entry.day)?.day != null && entry.day >= first && entry.day <= last,
    );

  const byDay = new Map<string, AgendaEntry[]>();

  for (const entry of valid) {
    const group = byDay.get(entry.day);

    if (group) group.push(entry);
    else byDay.set(entry.day, [entry]);
  }

  function entryFor(id: string | number) {
    return valid.find((entry) => `${entry.item.path}:${entry.field}` === id);
  }

  function moveEntry(entry: AgendaEntry, day: string) {
    if (day === entry.day || isPending(entry.item.path) || entry.item.readonly) return;
    const id = `${entry.item.path}:${entry.field}`;
    setMoves((current) => ({ ...current, [id]: day }));
    void move(entry.item, entry.field, entry.day, day, day).then((saved) => {
      setMoves((current) => {
        const next = { ...current };
        delete next[id];

        return next;
      });

      if (saved) {
        setWeekDay(day);

        if (day < first || day > last) onMonth(day);
      }
    });
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${entryFor(active.id)?.item.title ?? "item"}`,
    onDragOver: ({ active, over }) =>
      over ? `${entryFor(active.id)?.item.title ?? "Item"} is over ${over.id}` : undefined,
    onDragEnd: ({ active, over }) =>
      `${entryFor(active.id)?.item.title ?? "Item"} ${over ? `dropped on ${over.id}, saving` : "was not moved"}`,
    onDragCancel: ({ active }) => `Moving ${entryFor(active.id)?.item.title ?? "item"} cancelled`,
  };

  function dragEnd({ active, over }: DragEndEvent) {
    setDragging(null);

    const entry = entryFor(active.id);

    if (entry && over) moveEntry(entry, String(over.id));
  }

  return (
    <DndContext
      id="calendar"
      sensors={sensors}
      collisionDetection={detectCollision}
      accessibility={{ announcements, screenReaderInstructions: { draggable: instructions } }}
      onDragStart={({ active }) => setDragging(entryFor(active.id) ?? null)}
      onDragEnd={dragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <section
        aria-label="Calendar"
        data-calendar
        className="surface-panel min-w-0 space-y-3 p-3 md:p-5"
      >
        <div className="hidden flex-wrap items-center justify-between gap-2 md:flex">
          <h2 className="text-xl font-normal tracking-tight">{label}</h2>
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="icon"
              type="button"
              aria-label="Previous month"
              onClick={() => onMonth(moveMonth(first, -1))}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                setWeekDay(today);
                onMonth(today);
              }}
            >
              Today
            </Button>
            <Button
              variant="outline"
              size="icon"
              type="button"
              aria-label="Next month"
              onClick={() => onMonth(moveMonth(first, 1))}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div className="hidden grid-cols-7 gap-2 py-2 text-center text-xs text-muted-foreground md:grid">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2 md:hidden">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Previous week"
            onClick={() => changeWeek(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <p className="text-center text-sm text-subtle-foreground">
            Week of {formatDayForWeek(activeWeek)}
          </p>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Next week"
            onClick={() => changeWeek(1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setWeekDay(today);
              onMonth(today);
            }}
          >
            Today
          </Button>
        </div>
        {weeks.map((week) => (
          <div
            key={week[0]}
            className={
              week[0] === activeWeek
                ? "space-y-2 md:grid md:grid-cols-7 md:gap-2 md:space-y-0"
                : "hidden md:grid md:grid-cols-7 md:gap-2"
            }
            aria-label={`Week of ${week[0]}`}
          >
            {week.map((day) => (
              <DayCell
                key={day}
                day={day}
                outside={day < first || day > last}
                className={
                  day < first || day > last
                    ? "hidden rounded-2xl p-2 text-muted-foreground md:block md:min-h-24"
                    : "min-h-11 rounded-2xl p-2 md:min-h-24"
                }
              >
                <time
                  data-today={day === today}
                  dateTime={day}
                  className={
                    day === today
                      ? "inline-flex min-h-8 min-w-8 items-center justify-center gap-1 rounded-full bg-primary px-2 text-sm font-medium text-primary-foreground"
                      : "inline-flex min-h-8 min-w-8 items-center justify-center gap-1 px-2 text-sm text-subtle-foreground"
                  }
                >
                  <span className="md:hidden">{weekday.format(new Date(`${day}T00:00:00Z`))}</span>
                  {Number(day.slice(-2))}
                </time>
                {(byDay.get(day) ?? []).map((entry) => {
                  const collection = collections.find(
                    (candidate) => candidate.name === entry.item.collection,
                  );

                  return (
                    <CalendarChip
                      key={`${entry.item.path}:${entry.field}`}
                      entry={entry}
                      collection={collection}
                      pending={isPending(entry.item.path)}
                      onMove={(target) => moveEntry(entry, target)}
                    />
                  );
                })}
              </DayCell>
            ))}
          </div>
        ))}
        {valid.length === 0 && (
          <p className="text-sm text-muted-foreground">No dated items this month.</p>
        )}
      </section>
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <div className="pointer-events-none truncate rounded-md border bg-card px-2 py-2 text-sm font-semibold shadow-lg">
            {dragging.item.title}
          </div>
        )}
      </DragOverlay>
    </DndContext>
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
