import { daysBetween, parseVaultDate } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { fieldText } from "../../fields/field-value-view.tsx";

import { useCollectionItems } from "../../../lib/queries.ts";
import { Ring, WidgetEmpty, WidgetLoading, queryState } from "./parts.tsx";
import { num, str, type WidgetProps } from "./types.ts";

/* ---- countdown ----------------------------------------------------------------------------------- */

export function CountdownWidget({ options, meta }: WidgetProps) {
  const collectionName = str(options.collection);
  const collection = meta.collections.find((entry) => entry.name === collectionName);
  const items = useCollectionItems(collectionName);
  const explicit = str(options.date);
  const from = str(options.from);

  // Without a `field:`, the collection's first date field is used.
  const field =
    str(options.field) || collection?.fields.find((entry) => entry.type === "date")?.name || "";

  const target = useMemo(() => {
    if (explicit && parseVaultDate(explicit)?.day) {
      return { day: explicit, title: str(options.label) || explicit, path: "" };
    }

    if (!collectionName || !field) return null;

    const next = (items.data ?? [])
      .flatMap((item) => {
        const value = fieldText(item.fields[field]);

        return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= meta.today
          ? [{ day: value, title: item.title, path: item.path }]
          : [];
      })
      .toSorted((a, b) => a.day.localeCompare(b.day))[0];

    return next ?? null;
  }, [explicit, options.label, collectionName, field, items.data, meta.today]);

  if (!target) {
    const state = collectionName
      ? queryState(items, <WidgetLoading variant="figure" rows={2} />)
      : null;

    if (state) return state;

    return (
      <WidgetEmpty>
        {collectionName
          ? field
            ? `Nothing dated ahead in ${collection?.label ?? collectionName}.`
            : `${collection?.label ?? collectionName} has no date field.`
          : "Set a date, or a collection and a date field."}
      </WidgetEmpty>
    );
  }

  const left = daysBetween(meta.today, target.day);
  const passed = left < 0;
  // The ring shows how much of the wait has gone, so it needs a start: `from:`.
  const span = from && parseVaultDate(from)?.day ? daysBetween(from, target.day) : null;
  const label = str(options.label) || target.title;

  const count = (
    <span className="font-display text-3xl font-light tabular-nums">{Math.abs(left)}</span>
  );

  const body = (
    <div className="flex h-full items-center gap-5">
      {span !== null && span > 0 ? (
        <Ring value={1 - left / span} size={84} stroke={5}>
          {count}
        </Ring>
      ) : (
        <span className="flex size-21 shrink-0 items-center justify-center rounded-full border">
          {count}
        </span>
      )}
      <div className="min-w-0">
        <p className="text-xs uppercase tracking-eyebrow text-muted-foreground">
          {left === 0
            ? "Today"
            : left === 1
              ? "Tomorrow"
              : left === -1
                ? "Yesterday"
                : passed
                  ? `${-left} days ago`
                  : `${left} days to go`}
        </p>
        <p className="truncate font-display text-xl">{label}</p>
        <p className="text-sm text-muted-foreground">
          {new Intl.DateTimeFormat("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: target.day.slice(0, 4) === meta.today.slice(0, 4) ? undefined : "numeric",
            timeZone: "UTC",
          }).format(new Date(`${target.day}T00:00:00Z`))}
        </p>
      </div>
    </div>
  );

  return target.path ? (
    <Link to="/items/$" params={{ _splat: target.path }} className="block h-full">
      {body}
    </Link>
  ) : (
    body
  );
}

/* ---- focus timer --------------------------------------------------------------------------------- */

const TimerStateSchema = z.object({
  mode: z.enum(["focus", "break"]),
  /** Epoch ms when the running phase ends; null when paused. */
  endsAt: z.number().nullable(),
  /** Remaining ms while paused. */
  remaining: z.number(),
  rounds: z.number(),
});

type TimerState = z.infer<typeof TimerStateSchema>;

function chime() {
  try {
    const AudioContextClass = window.AudioContext;
    const context = new AudioContextClass();

    for (const [index, frequency] of [660, 880, 1320].entries()) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      oscillator.type = "sine";
      gain.gain.setValueAtTime(0.0001, context.currentTime + index * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + index * 0.18 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + index * 0.18 + 0.6);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(context.currentTime + index * 0.18);
      oscillator.stop(context.currentTime + index * 0.18 + 0.7);
    }
  } catch {
    // Audio can be blocked; the toast still tells.
  }
}

function storedTimer(key: string, focus: number): TimerState {
  try {
    const stored = TimerStateSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? "null"));

    if (stored.success) return stored.data;
  } catch {
    // ignore unreadable storage
  }

  return { mode: "focus", endsAt: null, remaining: focus, rounds: 0 };
}

export function FocusTimerWidget({ options }: WidgetProps) {
  const focus = num(options.minutes, 25) * 60_000;
  const rest = num(options.break, 5) * 60_000;
  const key = `brain.timer.${focus}.${rest}`;

  const [state, setState] = useState<TimerState>(() => storedTimer(key, focus));
  const [loadedKey, setLoadedKey] = useState(key);

  // New lengths in the settings start from their own saved state, not the old lengths' countdown.
  if (loadedKey !== key) {
    setLoadedKey(key);
    setState(storedTimer(key, focus));
  }

  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      // storage can be unavailable
    }
  }, [key, state]);

  useEffect(() => {
    if (state.endsAt === null) return undefined;

    const timer = setInterval(() => setNow(Date.now()), 250);

    return () => clearInterval(timer);
  }, [state.endsAt]);

  const length = state.mode === "focus" ? focus : rest;
  const remaining = state.endsAt === null ? state.remaining : Math.max(0, state.endsAt - now);

  useEffect(() => {
    if (state.endsAt !== null && remaining === 0) {
      chime();
      toast.success(
        state.mode === "focus" ? "Focus round done. Take a break." : "Break over. Back to it.",
      );
      setState((current) => ({
        mode: current.mode === "focus" ? "break" : "focus",
        endsAt: null,
        remaining: current.mode === "focus" ? rest : focus,
        rounds: current.mode === "focus" ? current.rounds + 1 : current.rounds,
      }));
    }
  }, [remaining, state.endsAt, state.mode, focus, rest]);

  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  const running = state.endsAt !== null;
  const clock = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  // While a round runs, the tab shows what is left, so the timer can be followed from another tab.
  useEffect(() => {
    if (!running) return undefined;
    const previous = document.title;
    document.title = `${clock} · ${state.mode === "focus" ? "Focus" : "Break"}`;

    return () => {
      document.title = previous;
    };
  }, [running, clock, state.mode]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <span data-running={running || undefined}>
        <Ring value={1 - remaining / length} size={148} stroke={6}>
          <span className="flex flex-col items-center">
            <span
              role="timer"
              aria-live="off"
              className="font-mono text-3xl font-light tabular-nums"
            >
              {clock}
            </span>
            <span className="text-2xs uppercase tracking-eyebrow text-muted-foreground">
              {state.mode} · {state.rounds} done
            </span>
          </span>
        </Ring>
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Reset"
          onClick={() =>
            setState({ mode: "focus", endsAt: null, remaining: focus, rounds: state.rounds })
          }
          className="flex size-9 items-center justify-center rounded-full bg-raised text-subtle-foreground transition-colors hover:bg-raised-strong hover:text-foreground"
        >
          <RotateCcw className="size-4" />
        </button>
        <button
          type="button"
          aria-label={running ? "Pause" : "Start"}
          onClick={() => {
            // The clock was idle while paused: catch it up so the dial starts from the right time.
            setNow(Date.now());
            setState((current) =>
              current.endsAt === null
                ? { ...current, endsAt: Date.now() + current.remaining }
                : { ...current, endsAt: null, remaining: Math.max(0, current.endsAt - Date.now()) },
            );
          }}
          className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground glow-accent transition-transform active:scale-95"
        >
          {running ? <Pause className="size-5" /> : <Play className="size-5 translate-x-px" />}
        </button>
        <button
          type="button"
          aria-label="Skip"
          onClick={() =>
            setState((current) => ({
              mode: current.mode === "focus" ? "break" : "focus",
              endsAt: null,
              remaining: current.mode === "focus" ? rest : focus,
              rounds: current.rounds,
            }))
          }
          className="flex size-9 items-center justify-center rounded-full bg-raised text-subtle-foreground transition-colors hover:bg-raised-strong hover:text-foreground"
        >
          <SkipForward className="size-4" />
        </button>
      </div>
    </div>
  );
}
