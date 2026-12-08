import {
  parseWikilinks,
  type Collection,
  type FieldValue,
  type GraphNode,
  type ItemSummary,
  type Meta,
  type YamlRecord,
  type YamlValue,
} from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { CloudOff, RotateCw } from "lucide-react";
import { animate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { collectionDotClass } from "../../../lib/collections.ts";
import { useLinkTargets } from "../../../lib/queries.ts";
import { styleVars } from "../../../lib/style-vars.ts";
import { cn } from "../../../lib/utils.ts";
import { findTarget } from "../../edit/values.ts";
import { fieldText } from "../../fields/field-value-view.tsx";
import { textOf } from "./types.ts";

const numberFormat = new Intl.NumberFormat("en-GB");

/** A number that counts up to its value when it comes into view. */
export function CountUp({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduced = useReducedMotion();
  const shown = useRef(0);

  useEffect(() => {
    const element = ref.current;

    if (!element || !inView) return undefined;

    const controls = animate(shown.current, value, {
      duration: reduced ? 0 : 1.1,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        shown.current = latest;
        element.textContent = numberFormat.format(Math.round(latest));
      },
    });

    return () => controls.stop();
  }, [value, inView, reduced]);

  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      0
    </span>
  );
}

/** A thin progress ring. `value` is 0 – 1. */
export function Ring({
  value,
  size = 56,
  stroke = 4,
  children,
  className,
  tone = "accent",
}: {
  value: number;
  size?: number;
  stroke?: number;
  children?: ReactNode;
  className?: string;
  tone?: "accent" | "warning" | "muted";
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, value));
  const id = useId();

  const colour =
    tone === "warning"
      ? "var(--warning)"
      : tone === "muted"
        ? "var(--muted-foreground)"
        : `url(#${CSS.escape(id)})`;

  return (
    <span
      ref={styleVars({ "--size": `${size}px` })}
      className={cn(
        "ring-box relative inline-flex shrink-0 items-center justify-center",
        className,
      )}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent-color)" />
            <stop offset="100%" stopColor="var(--accent-color-2)" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--raised-strong)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={colour}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          className="ring-arc"
        />
      </svg>
      {children && (
        <span className="absolute inset-0 flex items-center justify-center">{children}</span>
      )}
    </span>
  );
}

/** Small bars for a series of counts, oldest first. */
export function Spark({ values, className }: { values: number[]; className?: string }) {
  const max = Math.max(1, ...values);

  return (
    <span className={cn("flex h-8 items-end gap-1", className)} aria-hidden="true">
      {values.map((value, index) => (
        <span
          // oxlint-disable-next-line react/no-array-index-key -- a position is the identity of a series bar
          key={index}
          ref={styleVars({ "--h": `${Math.max(8, (value / max) * 100)}%`, "--i": index })}
          className="spark-bar w-full rounded-full"
          data-empty={value === 0 || undefined}
        />
      ))}
    </span>
  );
}

export function CollectionDot({ collection }: { collection?: Collection }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        collection ? collectionDotClass[collection.color] : "bg-collection-white",
      )}
    />
  );
}

export function WidgetEmpty({
  icon,
  children,
  action,
}: {
  icon?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-24 flex-col items-center justify-center gap-2.5 text-center text-sm text-muted-foreground">
      {icon && <span className="widget-empty-icon">{icon}</span>}
      <p className="max-w-64 text-balance">{children}</p>
      {action}
    </div>
  );
}

/** Placeholder rows in the shape of a widget's content, while its data loads. */
export function WidgetLoading({
  rows = 3,
  variant = "rows",
}: {
  rows?: number;
  variant?: "rows" | "figure" | "block";
}) {
  return (
    <div role="status" aria-label="Loading" className="flex h-full min-h-24 flex-col gap-3">
      {variant === "figure" && <span className="widget-shimmer h-12 w-24 rounded-xl" />}
      {variant === "block" ? (
        <span className="widget-shimmer min-h-24 flex-1 rounded-2xl" />
      ) : (
        Array.from({ length: rows }, (_, index) => (
          <span
            // oxlint-disable-next-line react/no-array-index-key -- placeholder rows have no identity
            key={index}
            ref={styleVars({ "--w": `${92 - ((index * 17) % 40)}%` })}
            className="widget-shimmer widget-shimmer-row h-4 rounded-full"
          />
        ))
      )}
    </div>
  );
}

/** A request that failed, with a retry. */
export function WidgetError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div
      role="alert"
      className="flex h-full min-h-24 flex-col items-center justify-center gap-2.5 text-center text-sm"
    >
      <span className="widget-empty-icon" data-tone="danger">
        <CloudOff className="size-5" />
      </span>
      <p className="max-w-64 text-balance text-muted-foreground">
        Could not load this: {error.message}
      </p>
      <button type="button" onClick={retry} className="widget-pill">
        <RotateCw className="size-3.5" />
        Retry
      </button>
    </div>
  );
}

interface QueryLike {
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  refetch: () => Promise<object>;
  fetchStatus?: string;
}

/**
 * What a widget shows instead of its content while a query has no data: a loading skeleton, or the
 * error with a retry. `null` once there is data to show (also when a disabled query never runs).
 */
export function queryState(
  query: QueryLike,
  loading: ReactNode = <WidgetLoading />,
): ReactNode | null {
  if (query.isError && query.error) {
    return <WidgetError error={query.error} retry={() => void query.refetch()} />;
  }

  if (query.isPending && query.fetchStatus !== "idle") return loading;

  return null;
}

type Targets = Pick<GraphNode, "id" | "slug" | "title">[];

/** Text with each `[[link]]` read as its alias, or the title of the note it points to. */
function readableLinks(text: string, targets: Targets): string {
  let out = "";
  let end = 0;

  for (const link of parseWikilinks(text)) {
    out += text.slice(end, link.index);
    out += link.alias ?? findTarget(link.target, targets)?.title ?? link.target;
    end = link.index + link.raw.length;
  }

  return out + text.slice(end);
}

export function summaryText(
  item: ItemSummary,
  collection: Collection | undefined,
  targets: Targets = [],
): string {
  return (collection?.summary ?? [])
    .map((field) => readableLinks(fieldText(item.fields[field]), targets))
    .filter(Boolean)
    .join(" · ");
}

export function ItemLink({
  item,
  meta,
  trailing,
  className,
}: {
  item: ItemSummary;
  meta: Meta;
  trailing?: ReactNode;
  className?: string;
}) {
  const targets = useLinkTargets();
  const collection = meta.collections.find((entry) => entry.name === item.collection);
  const summary = summaryText(item, collection, targets.data);

  return (
    <Link
      to="/items/$"
      params={{ _splat: item.path }}
      className={cn(
        "group flex min-h-11 items-center gap-3 rounded-2xl px-3 py-2 transition-colors hover:bg-raised",
        className,
      )}
    >
      <CollectionDot collection={collection} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-foreground">{item.title}</span>
        {summary && <span className="truncate text-xs text-muted-foreground">{summary}</span>}
      </span>
      {trailing}
    </Link>
  );
}

/** A tiny deterministic PRNG, so a "random" pick stays the same for the whole day. */
export function seeded(seed: string) {
  let h = 1779033703 ^ seed.length;

  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }

  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;

    return (h >>> 0) / 4294967296;
  };
}

function isBlank(value: FieldValue | undefined): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

function matchesOne(value: FieldValue | undefined, expected: YamlValue): boolean {
  // An empty value means "not set": an empty list counts as not set too.
  if (expected === null || expected === "") return isBlank(value);

  const wanted = Array.isArray(expected)
    ? expected.map((entry) => textOf(entry))
    : [textOf(expected)];

  if (Array.isArray(value)) return value.some((entry) => wanted.includes(fieldText(entry)));

  if (expected === true || expected === false) return value === expected;

  return !isBlank(value) && wanted.includes(fieldText(value));
}

/** Whether an item's fields hold every `field: value` of a widget's `where:`. */
export function matchesWhere(item: ItemSummary, where: YamlRecord): boolean {
  return Object.entries(where).every(([key, expected]) => matchesOne(item.fields[key], expected));
}

function isNumber(value: FieldValue | undefined): value is number {
  return typeof value === "number";
}

function compareValues(left: FieldValue | undefined, right: FieldValue | undefined): number {
  if (isBlank(left) && isBlank(right)) return 0;

  if (isBlank(left)) return 1;

  if (isBlank(right)) return -1;

  if (isNumber(left) && isNumber(right)) return left - right;

  return fieldText(left).localeCompare(fieldText(right));
}

/** Sorts by a field name, `-field` for descending, or `title`. Blank values go last. */
export function sortItems(items: ItemSummary[], sort: string | null): ItemSummary[] {
  if (!sort) return items;
  const descending = sort.startsWith("-");
  const key = descending ? sort.slice(1) : sort;

  return items.toSorted((a, b) => {
    const order =
      key === "title"
        ? a.title.localeCompare(b.title)
        : compareValues(a.fields[key], b.fields[key]);

    const blank = isBlank(a.fields[key]) !== isBlank(b.fields[key]);

    return descending && !blank ? -order : order;
  });
}
