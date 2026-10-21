import { addDays, parseVaultDate } from "@brain/shared";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { Button } from "./button.tsx";
import { Input } from "./input.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx";
import { SelectField } from "./select-field.tsx";

function shiftMonth(month: string, delta: number) {
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);

  return date.toISOString().slice(0, 7);
}

export function DatePicker({
  label,
  value,
  onChange,
  onStartEditing,
  invalid,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onStartEditing?: () => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const today = new Date().toLocaleDateString("en-CA");
  const [open, setOpen] = useState(false);

  const [month, setMonth] = useState(
    z.iso.date().safeParse(value).success ? value.slice(0, 7) : today.slice(0, 7),
  );

  const [text, setText] = useState(value);
  const [error, setError] = useState(false);
  const first = `${month}-01`;
  const offset = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -offset);
  const year = Number(month.slice(0, 4));
  const currentYear = Number(today.slice(0, 4));

  const years = [
    ...new Set([year, ...Array.from({ length: 101 }, (_, index) => currentYear - 80 + index)]),
  ].toSorted((a, b) => b - a);

  const months = Array.from({ length: 12 }, (_, index) => ({
    value: String(index + 1).padStart(2, "0"),
    label: new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(
      new Date(Date.UTC(2026, index, 1)),
    ),
  }));

  function choose(date: string) {
    onStartEditing?.();
    onChange(date);
    setError(false);
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);

        if (next) {
          onStartEditing?.();
          setText(value);
          setError(false);

          if (z.iso.date().safeParse(value).success) setMonth(value.slice(0, 7));
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          layout="row"
          disabled={disabled}
          aria-label={label}
          aria-invalid={invalid || error}
        >
          <span className={value ? "text-foreground" : "text-muted-foreground"}>
            {value
              ? z.iso.date().safeParse(value).success
                ? new Intl.DateTimeFormat("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    timeZone: "UTC",
                  }).format(new Date(`${value}T12:00:00Z`))
                : value
              : "Choose date"}
          </span>
          <CalendarDays aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={8}
        className="max-h-(--radix-popover-content-available-height) w-[22rem] max-w-[calc(100vw-1rem)] overflow-y-auto"
      >
        <div className="space-y-3" data-date-picker>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Previous month"
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft />
            </Button>
            <div className="min-w-0 flex-1">
              <SelectField
                label="Month"
                value={month.slice(5)}
                options={months}
                onChange={(next) => setMonth(`${year}-${next}`)}
              />
            </div>
            <div className="w-[5.5rem] shrink-0">
              <SelectField
                label="Year"
                value={String(year)}
                options={years.map((entry) => ({ value: String(entry), label: String(entry) }))}
                onChange={(next) => setMonth(`${next}-${month.slice(5)}`)}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Next month"
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1" role="grid" aria-label="Choose a date">
            {Array.from({ length: 42 }, (_, index) => {
              const day = addDays(start, index);

              return (
                <button
                  type="button"
                  key={day}
                  data-date={day}
                  aria-label={`Choose ${day}`}
                  aria-pressed={day === value}
                  className={
                    day === value
                      ? "date-day bg-primary text-primary-foreground"
                      : day === today
                        ? "date-day border-primary text-primary"
                        : day.slice(0, 7) !== month
                          ? "date-day text-muted-foreground"
                          : "date-day hover:bg-accent"
                  }
                  onClick={() => choose(day)}
                  onKeyDown={(event) => {
                    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
                      event.key
                    ];

                    if (step) {
                      event.preventDefault();
                      event.currentTarget.parentElement
                        ?.querySelector<HTMLButtonElement>(`[data-date="${addDays(day, step)}"]`)
                        ?.focus();
                    }
                  }}
                >
                  {Number(day.slice(-2))}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <Input
              aria-label={`${label} value`}
              placeholder="YYYY-MM-DD"
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-invalid={error}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();

                  if (text === "" || parseVaultDate(text)) choose(text);
                  else setError(true);
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (text === "" || parseVaultDate(text)) choose(text);
                else setError(true);
              }}
            >
              Apply
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              Use YYYY-MM-DD, YYYY-MM, or YYYY.
            </p>
          )}
          <div className="flex justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => choose("")}>
              Clear
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => choose(today)}>
              Today
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
