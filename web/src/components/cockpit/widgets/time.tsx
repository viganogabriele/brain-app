import { daysBetween, parseVaultDate } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { fieldText } from "../../fields/field-value-view.tsx";

import { useCollectionItems } from "../../../lib/queries.ts";
import { Ring, WidgetEmpty } from "./parts.tsx";
import { num, str, type WidgetProps } from "./types.ts";

/* ---- countdown ----------------------------------------------------------------------------------- */

export function CountdownWidget({ options, meta }: WidgetProps) {
  const collectionName = str(options.collection);
  const field = str(options.field);
  const items = useCollectionItems(collectionName);
  const explicit = str(options.date);
  const from = str(options.from);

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
    return (
      <WidgetEmpty>
        {collectionName ? "Nothing upcoming." : "Set a date, or a collection and a date field."}
      </WidgetEmpty>
    );
  }

  const left = daysBetween(meta.today, target.day);
  const total = from ? Math.max(1, daysBetween(from, target.day)) : Math.max(left, 30);
  const ratio = 1 - left / total;
  const label = str(options.label) || target.title;

  const body = (
    <div className="flex h-full items-center gap-5">
      <Ring value={ratio} size={84} stroke={5}>
        <span className="font-display text-2xl font-light tabular-nums">{left}</span>
      </Ring>
      <div className="min-w-0">
        <p className="text-xs uppercase tracking-eyebrow text-muted-foreground">
          {left === 0 ? "Today" : left === 1 ? "Tomorrow" : `${left} days to go`}
        </p>
        <p className="truncate font-display text-xl">{label}</p>
        <p className="text-sm text-muted-foreground">
          {new Intl.DateTimeFormat("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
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

export function FocusTimerWidget({ options }: WidgetProps) {
  const focus = num(options.minutes, 25) * 60_000;
  const rest = num(options.break, 5) * 60_000;
  const key = `brain.timer.${focus}.${rest}`;

  const [state, setState] = useState<TimerState>(() => {
    try {
      const stored = TimerStateSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? "null"));

      if (stored.success) return stored.data;
    } catch {
      // ignore unreadable storage
    }

    return { mode: "focus", endsAt: null, remaining: focus, rounds: 0 };
  });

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

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <span data-running={running || undefined}>
        <Ring value={1 - remaining / length} size={148} stroke={6}>
          <span className="flex flex-col items-center">
            <span className="font-mono text-3xl font-light tabular-nums">
              {String(minutes).padStart(2, "0")}:{String(seconds).padStart(2, "0")}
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
          onClick={() =>
            setState((current) =>
              current.endsAt === null
                ? { ...current, endsAt: Date.now() + current.remaining }
                : { ...current, endsAt: null, remaining: Math.max(0, current.endsAt - Date.now()) },
            )
          }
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
