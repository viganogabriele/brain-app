import { Link } from "@tanstack/react-router";
import { CheckCircle2, Lock, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";

import { useTheme } from "../../../lib/cockpit.tsx";
import { useCollectionItems, useProblems, useToday } from "../../../lib/queries.ts";
import { useSessionInfo } from "../../../lib/session.ts";
import { useTasks } from "../../../lib/tasks.ts";
import { collectionDotClass } from "../../../lib/collections.ts";
import { cn } from "../../../lib/utils.ts";
import { BigNumber, Ring, Spark, WidgetEmpty, WidgetLoading, queryState } from "./parts.tsx";
import { filterItems } from "../../collection/model.ts";
import { fieldLabel, valueLabel, valueTone } from "../../collection/presentation.ts";
import { fieldText } from "../../fields/field-value-view.tsx";
import {
  bool,
  conditionsFor,
  record,
  str,
  searchFor,
  strings,
  textOf,
  useStable,
  type WidgetProps,
} from "./types.ts";

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      clearTimeout(timer);

      if (document.hidden) return;
      const date = new Date();
      setNow(date);
      timer = setTimeout(tick, intervalMs - (date.getTime() % intervalMs));
    };

    tick();
    document.addEventListener("visibilitychange", tick);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [intervalMs]);

  return now;
}

export function partOfDay(hour: number): string {
  if (hour < 5) return "Good night";

  if (hour < 12) return "Good morning";

  if (hour < 18) return "Good afternoon";

  if (hour < 22) return "Good evening";

  return "Good night";
}

function weekNumber(date: Date): number {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const start = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));

  return Math.ceil(((target.getTime() - start.getTime()) / 86_400_000 + 1) / 7);
}

function progress(now: Date) {
  const day = (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86_400;
  const weekday = (now.getDay() + 6) % 7;
  const week = (weekday + day) / 7;
  const start = new Date(now.getFullYear(), 0, 1).getTime();
  const end = new Date(now.getFullYear() + 1, 0, 1).getTime();
  const year = (now.getTime() - start) / (end - start);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  const month = (now.getTime() - monthStart) / (monthEnd - monthStart);

  return { day, week, month, year };
}

const word = {
  hidden: { opacity: 0, y: 8 },
  shown: { opacity: 1, y: 0 },
};

interface Fact {
  key: string;
  text: string;
  to: "/tasks" | "/today" | "/problems";
  tone?: "warning" | "accent";
}

/** Today's numbers as short facts, each opening the page that lists them. */
function useFacts(): Fact[] | "loading" | null {
  const today = useToday();
  const tasks = useTasks();
  const problems = useProblems();

  // Without the numbers the line is left out rather than guessed.
  if (today.isError || tasks.isError) return null;

  if (!tasks.data || !today.data) return "loading";

  const day = today.data.today;
  const open = tasks.data.filter((task) => !task.done);
  const overdue = open.filter((task) => task.due !== null && task.due < day).length;
  const dueToday = open.filter((task) => task.due === day).length;
  // Today's agenda covers the next two weeks (server/src/index/agenda.ts).
  const upcoming = today.data.agenda.filter((entry) => !entry.overdue).length;
  const problemCount = problems.data?.length ?? 0;
  const facts: Fact[] = [];

  if (overdue > 0)
    facts.push({ key: "overdue", text: `${overdue} overdue`, to: "/tasks", tone: "warning" });

  if (dueToday > 0)
    facts.push({ key: "today", text: `${dueToday} due today`, to: "/tasks", tone: "accent" });

  if (open.length > 0)
    facts.push({ key: "open", text: plural(open.length, "open task"), to: "/tasks" });

  if (upcoming > 0)
    facts.push({
      key: "dates",
      text: `${plural(upcoming, "date")} in the next two weeks`,
      to: "/today",
    });

  if (problemCount > 0)
    facts.push({
      key: "problems",
      text: plural(problemCount, "problem"),
      to: "/problems",
      tone: "warning",
    });

  return facts;
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

function HeroClock() {
  const now = useNow(60_000);

  const zone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " "),
    [],
  );

  return (
    <div className="pb-1 max-sm:hidden md:text-right">
      <p className="font-mono text-4xl font-light tabular-nums tracking-tight md:text-5xl">
        <time dateTime={now.toISOString().slice(0, 16)}>
          {String(now.getHours()).padStart(2, "0")}
          <span className="clock-colon">:</span>
          {String(now.getMinutes()).padStart(2, "0")}
        </time>
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{zone}</p>
    </div>
  );
}

export function HeroWidget({ options }: WidgetProps) {
  const { theme, file } = useTheme();
  const now = useNow(60_000);
  const facts = useFacts();
  const compact = str(options.style) === "compact";
  const showClock = bool(options.clock, true);
  const showProgress = bool(options.progress, false);
  const greeting = str(options.greeting) || partOfDay(now.getHours());
  const session = useSessionInfo();
  const signedIn = session.data?.user?.name?.split(" ")[0];
  // A theme file that names the app wins; otherwise greet whoever is signed in.
  const name = str(options.name) || (file?.exists ? theme.name : (signedIn ?? theme.name));
  const subtitle = str(options.subtitle);
  const p = progress(now);

  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(now);

  return (
    <div
      className={cn(
        "relative flex h-full flex-col justify-between gap-6",
        compact ? "py-2" : "py-4",
      )}
    >
      <div className="min-w-0 space-y-4">
        <p className="flex min-h-11 items-center gap-2 pr-28 text-xs font-medium uppercase tracking-eyebrow text-muted-foreground sm:pr-40 md:min-h-9">
          <span className="live-dot" />
          <span className="truncate">
            {date}
            <span className="max-sm:hidden"> · week {weekNumber(now)}</span>
          </span>
        </p>
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <motion.h1
            initial="hidden"
            animate="shown"
            transition={{ staggerChildren: 0.08, delayChildren: 0.05 }}
            className={cn(
              "min-w-0 font-display leading-display tracking-tight",
              compact ? "text-4xl md:text-5xl" : "text-4xl sm:text-5xl md:text-7xl",
            )}
          >
            <motion.span variants={word} className="inline-block text-subtle-foreground">
              {greeting}
              {name ? "," : ""}
            </motion.span>{" "}
            {name && (
              <motion.span
                variants={word}
                className="inline-block max-w-full break-words font-serif italic text-gradient"
              >
                {name}.
              </motion.span>
            )}
          </motion.h1>
          {showClock && <HeroClock />}
        </div>
        {subtitle ? (
          <p className="max-w-2xl text-base text-subtle-foreground">{subtitle}</p>
        ) : facts === null ? null : facts !== "loading" ? (
          <ul aria-label="Today in numbers" className="flex flex-wrap gap-2">
            {facts.map((fact) => (
              <li key={fact.key}>
                <Link to={fact.to} className="fact-pill" data-tone={fact.tone}>
                  {fact.text}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          // Nothing is claimed before the numbers have loaded.
          <div aria-hidden="true" className="flex gap-2">
            <span className="widget-shimmer h-8 w-28 rounded-full" />
            <span className="widget-shimmer h-8 w-44 rounded-full" />
          </div>
        )}
      </div>
      {showProgress && (
        <ul
          aria-label="Time gone"
          className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap sm:gap-x-8 sm:gap-y-4"
        >
          {(
            [
              ["Day", p.day],
              ["Week", p.week],
              ["Month", p.month],
              ["Year", p.year],
            ] as const
          ).map(([label, value]) => (
            <li key={label} className="flex items-center gap-3 max-sm:flex-col max-sm:gap-1">
              <Ring value={value} size={40} stroke={3}>
                <span aria-hidden="true" className="text-3xs tabular-nums text-subtle-foreground">
                  {Math.floor(value * 100)}
                </span>
              </Ring>
              <span className="text-xs leading-tight text-muted-foreground">
                {label}
                <br className="max-sm:hidden" />
                <span className="text-foreground max-sm:sr-only">
                  {Math.floor(value * 100)}% gone
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ */

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function StatWidget({ options, meta }: WidgetProps) {
  const name = str(options.collection);
  const collection = meta.collections.find((entry) => entry.name === name);
  const items = useCollectionItems(name);
  const where = useStable(record(options.where));

  const filtered = useMemo(
    () => filterItems(items.data ?? [], conditionsFor(where), ""),
    [items.data, where],
  );

  const dateField =
    str(options.field) || collection?.fields.find((field) => field.type === "date")?.name || "";

  const months = useMemo(() => {
    const now = new Date();

    const keys = Array.from({ length: 12 }, (_, index) =>
      monthKey(new Date(now.getFullYear(), now.getMonth() - 11 + index, 1)),
    );

    const counts = new Map(keys.map((key) => [key, 0]));

    for (const item of filtered) {
      const month = fieldText(item.fields[dateField]).slice(0, 7);

      if (counts.has(month)) counts.set(month, (counts.get(month) ?? 0) + 1);
    }

    return keys.map((key) => counts.get(key) ?? 0);
  }, [filtered, dateField]);

  if (!collection) return <WidgetEmpty>Choose a collection in the settings.</WidgetEmpty>;

  const state = queryState(items, <WidgetLoading variant="figure" rows={1} />);

  if (state) return state;

  return (
    <Link
      to="/c/$name"
      params={{ name: collection.name }}
      search={searchFor(options)}
      className="group flex h-full flex-col justify-between gap-4"
    >
      <div className="flex items-end justify-between gap-3">
        <BigNumber
          value={filtered.length}
          className="font-display text-5xl font-light tracking-tight"
        />
        {dateField && months.some(Boolean) && <Spark values={months} className="w-24" />}
      </div>
      <p className="flex items-center gap-2 text-sm text-subtle-foreground">
        <span className={cn("size-2 rounded-full", collectionDotClass[collection.color])} />
        {str(options.label) ||
          (Object.keys(where).length
            ? Object.entries(where)
                .map(([key, value]) => `${fieldLabel(key)}: ${valueLabel(textOf(value))}`)
                .join(", ")
            : dateField
              ? `${fieldLabel(dateField)} · 12 months`
              : `${collection.label.toLowerCase()} in total`)}
        <span className="ml-auto -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100">
          →
        </span>
      </p>
    </Link>
  );
}

/* ------------------------------------------------------------------------------------------------ */

const nameOf = (value: string) => (value === "" ? "None" : valueLabel(value));

export function BreakdownWidget({ options, meta }: WidgetProps) {
  const name = str(options.collection);
  const collection = meta.collections.find((entry) => entry.name === name);
  const fieldName = str(options.field);
  const field = collection?.fields.find((entry) => entry.name === fieldName);
  const items = useCollectionItems(name);

  const groups = useMemo(() => {
    const counts = new Map<string, number>();

    for (const value of field?.values ?? []) counts.set(value, 0);

    for (const item of items.data ?? []) {
      const raw = item.fields[fieldName];

      const values = Array.isArray(raw) ? raw.map((entry) => fieldText(entry)) : [fieldText(raw)];

      for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    }

    return [...counts].map(([value, count]) => ({ value, count }));
  }, [items.data, field, fieldName]);

  if (!collection || !fieldName) {
    return <WidgetEmpty>Choose a collection and a field to group by.</WidgetEmpty>;
  }

  const state = queryState(items, <WidgetLoading variant="figure" rows={2} />);

  if (state) return state;

  if (groups.every((group) => group.count === 0) && collection.hiddenCount)
    return (
      <WidgetEmpty icon={<Lock className="size-5" />} hidden={collection.hiddenCount}>
        Nothing in {collection.label} to count.
      </WidgetEmpty>
    );

  // A declared value keeps the colour it has on badges and boards; other fields go by position.
  const toneOf = (value: string) =>
    value === ""
      ? "none"
      : (valueTone(field, value) ?? groups.findIndex((group) => group.value === value) % 6);

  const total = Math.max(
    1,
    groups.reduce((sum, group) => sum + group.count, 0),
  );

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex items-baseline gap-3">
        <BigNumber
          value={groups.reduce((sum, group) => sum + group.count, 0)}
          className="font-display text-4xl font-light tracking-tight"
        />
        <span className="text-sm text-muted-foreground">{collection.label.toLowerCase()}</span>
      </div>
      <div className="flex h-3 w-full gap-1 overflow-hidden rounded-full">
        {groups
          .filter((group) => group.count > 0)
          .map((group, index) => (
            <motion.span
              key={group.value}
              data-tip={`${nameOf(group.value)}: ${group.count}`}
              className="segment h-full rounded-full"
              data-value-tone={toneOf(group.value)}
              initial={{ flexGrow: 0.001 }}
              animate={{ flexGrow: group.count / total }}
              transition={{
                delay: 0.1 + index * 0.06,
                type: "spring",
                stiffness: 120,
                damping: 20,
              }}
            />
          ))}
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        {groups.map((group) => (
          <li key={group.value} className="flex items-center gap-2">
            <span
              className="segment size-2 shrink-0 rounded-full"
              data-value-tone={toneOf(group.value)}
            />
            <Link
              to="/c/$name"
              params={{ name: collection.name }}
              search={{ filter: fieldName, value: group.value }}
              className="truncate text-subtle-foreground hover:text-foreground"
            >
              {nameOf(group.value)}
            </Link>
            <span className="ml-auto tabular-nums text-muted-foreground">{group.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ */

export function ProblemsWidget() {
  const problems = useProblems();
  const state = queryState(problems, <WidgetLoading variant="figure" rows={1} />);

  if (state) return state;

  const list = problems.data ?? [];
  const files = new Set(list.map((problem) => problem.path)).size;

  return (
    <Link to="/problems" className="group flex h-full items-center gap-5">
      <Ring value={1} size={76} stroke={5} tone={list.length ? "warning" : "accent"}>
        {list.length === 0 ? (
          <CheckCircle2 className="size-6 text-primary" />
        ) : (
          <TriangleAlert className="size-6 text-warning" />
        )}
      </Ring>
      <div className="min-w-0">
        <p className="font-display text-3xl font-light">
          {list.length === 0 ? "All clear" : <BigNumber value={list.length} />}
        </p>
        <p className="text-sm text-muted-foreground">
          {list.length === 0
            ? "The vault is consistent"
            : `${list.length === 1 ? "problem" : "problems"} in ${files} ${files === 1 ? "file" : "files"}`}
        </p>
      </div>
    </Link>
  );
}

/* ------------------------------------------------------------------------------------------------ */

export function ClockWidget({ options }: WidgetProps) {
  const now = useNow(60_000);
  const zones = strings(options.zones);
  const list = zones.length ? zones : [Intl.DateTimeFormat().resolvedOptions().timeZone];
  const hour24 = bool(options.hour24, true);

  return (
    <ul className="flex h-full flex-col justify-center gap-3">
      {list.map((zone) => {
        let time = "—";
        let day = "";

        try {
          time = new Intl.DateTimeFormat("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: !hour24,
            timeZone: zone,
          }).format(now);
          day = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: zone }).format(now);
        } catch {
          time = "invalid zone";
        }

        return (
          <li key={zone} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-sm text-subtle-foreground">
              {zone.split("/").at(-1)?.replaceAll("_", " ")}
              <span className="ml-2 text-xs text-muted-foreground">{day}</span>
            </span>
            <span
              className={cn(
                "font-mono tabular-nums",
                list.length === 1 ? "text-5xl font-light" : "text-2xl",
              )}
            >
              {time}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
