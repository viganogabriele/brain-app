import {
  staleDays,
  addDays,
  daysBetween,
  type AgendaEntry,
  type Collection,
  type FieldDef,
  type GraphNode,
  type ItemSummary,
  type Meta,
} from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  CalendarCheck2,
  Dices,
  Hourglass,
  Lock,
  Network,
  Pin,
  SearchX,
  Shuffle,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";

import { useActivity } from "../../../lib/cockpit.tsx";
import { formatCount, formatDay, relativeAge } from "../../../lib/format.ts";
import { usePrivateMode } from "../../../lib/private-mode.tsx";
import {
  useAgenda,
  useCollectionItems,
  useGraph,
  useItem,
  useLinkTargets,
  useToday,
} from "../../../lib/queries.ts";
import { styleVars } from "../../../lib/style-vars.ts";
import { cn } from "../../../lib/utils.ts";
import { gistOf } from "../../collection/item-gist.ts";
import { filterItems, sortItems } from "../../collection/model.ts";
import { fieldLabel } from "../../collection/presentation.ts";
import { EnumValue } from "../../fields/enum-value.tsx";
import { fieldText } from "../../fields/field-value-view.tsx";
import { layoutGraph } from "../../graph/graph-model.ts";
import { Markdown, displayBody } from "../../markdown/markdown.tsx";
import { OVERDUE_DAYS, agendaGroups } from "./agenda-model.ts";
import {
  CollectionDot,
  ItemLink,
  WidgetEmpty,
  WidgetLoading,
  queryState,
  seeded,
} from "./parts.tsx";
import {
  bool,
  conditionsFor,
  num,
  record,
  str,
  strings,
  useStable,
  type WidgetProps,
} from "./types.ts";

const list = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.04 } },
};

const row = {
  hidden: { opacity: 0, y: 6 },
  shown: { opacity: 1, y: 0 },
};

/* ---- collection ---------------------------------------------------------------------------------- */

/** What a list is sorted by, at the end of each line: the order explains itself. */
function sortValue(item: ItemSummary, field: FieldDef | undefined, today: string) {
  const value = field && fieldText(item.fields[field.name]);

  if (!value || (field.type !== "date" && field.type !== "number")) return undefined;

  return (
    <span
      className="shrink-0 text-xs tabular-nums text-muted-foreground"
      data-tip={`${fieldLabel(field.name)}: ${value}`}
    >
      {field.type === "date" ? relativeAge(value, today) : formatCount(Number(value))}
    </span>
  );
}

function CardFacts({
  item,
  collection,
  today,
  hideStates,
}: {
  item: ItemSummary;
  collection: Collection;
  today: string;
  hideStates: string[];
}) {
  const gist = gistOf(item, collection, today);
  const states = gist.states.filter((state) => !hideStates.includes(state.field.name));

  return gist.date || states.length ? (
    <span className="mt-auto flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
      {states.map((state) => (
        <EnumValue key={state.field.name} {...state} />
      ))}
      {gist.date}
    </span>
  ) : null;
}

export function CollectionWidget({ options, meta }: WidgetProps) {
  const name = str(options.collection);
  const collection = meta.collections.find((entry) => entry.name === name);
  const items = useCollectionItems(name);
  const where = useStable(record(options.where));
  const limit = num(options.limit, 6);
  const display = str(options.display, "list");

  const sort = str(options.sort);

  const shown = useMemo(() => {
    const kept = filterItems(items.data ?? [], conditionsFor(where), "");

    return (sort ? sortItems(kept, collection, sort) : kept).slice(0, limit);
  }, [items.data, collection, where, sort, limit]);

  if (!collection) return <WidgetEmpty>Choose a collection in the settings.</WidgetEmpty>;

  const pinned = Object.entries(where).flatMap(([key, value]) =>
    Array.isArray(value) && value.length > 1 ? [] : [key],
  );

  const sortName = sort.replace(/^-/, "");
  const sortField = collection.fields.find((field) => field.name === sortName);

  const state = queryState(
    items,
    display === "list" ? <WidgetLoading rows={4} /> : <WidgetLoading variant="block" />,
  );

  if (state) return state;

  const filtered = Object.keys(where).length > 0;

  if (shown.length === 0) {
    return (
      <WidgetEmpty icon={<SearchX className="size-5" />} hidden={collection.hiddenCount}>
        {filtered ? `Nothing in ${collection.label} matches this filter.` : "Nothing here yet."}
      </WidgetEmpty>
    );
  }

  if (display === "cards") {
    return (
      <motion.ul variants={list} initial="hidden" animate="shown" className="auto-grid gap-2.5">
        {shown.map((item) => (
          <motion.li key={item.path} variants={row}>
            <Link
              to="/items/$"
              params={{ _splat: item.path }}
              className="lift flex h-full min-h-24 flex-col gap-1.5 rounded-2xl border bg-raised p-3.5 transition-colors hover:bg-raised-strong"
            >
              <span className="line-clamp-2 text-sm font-medium leading-snug">{item.title}</span>
              {item.excerpt && <span data-item-excerpt>{item.excerpt}</span>}
              <CardFacts
                item={item}
                collection={collection}
                today={meta.today}
                hideStates={pinned}
              />
            </Link>
          </motion.li>
        ))}
      </motion.ul>
    );
  }

  if (display === "chips") {
    return (
      <div className="flex flex-wrap gap-2">
        {shown.map((item) => (
          <Link
            key={item.path}
            to="/items/$"
            params={{ _splat: item.path }}
            className="inline-flex items-center gap-2 rounded-full border bg-raised px-3 py-1.5 text-sm transition-colors hover:bg-raised-strong"
          >
            <CollectionDot collection={collection} />
            {item.title}
          </Link>
        ))}
      </div>
    );
  }

  return (
    <motion.ul variants={list} initial="hidden" animate="shown" className="-mx-3 flex flex-col">
      {shown.map((item) => (
        <motion.li key={item.path} variants={row}>
          <ItemLink
            item={item}
            meta={meta}
            hideStates={pinned}
            omitField={sortField?.type === "date" ? sortField.name : undefined}
            trailing={sortValue(item, sortField, meta.today)}
          />
        </motion.li>
      ))}
    </motion.ul>
  );
}

/* ---- agenda -------------------------------------------------------------------------------------- */

function AgendaLine({
  entry,
  meta,
  trailing,
}: {
  entry: AgendaEntry;
  meta: Meta;
  trailing: string;
}) {
  return (
    <li>
      <ItemLink
        item={entry.item}
        meta={meta}
        omitField={entry.field}
        className="py-1.5"
        trailing={<span className="shrink-0 text-xs text-muted-foreground">{trailing}</span>}
      />
    </li>
  );
}

export function AgendaWidget({ options, meta }: WidgetProps) {
  const days = num(options.days, 30);
  const today = meta.today;
  const only = useStable(strings(options.collections));
  const overdue = useStable(strings(options.overdue));

  const agenda = useAgenda(
    overdue.length ? addDays(today, -OVERDUE_DAYS) : today,
    addDays(today, days),
  );

  const limit = num(options.limit, 8);

  const groups = useMemo(
    () => agendaGroups(agenda.data ?? [], { today, limit, only, overdue }),
    [agenda.data, today, limit, only, overdue],
  );

  const state = queryState(agenda, <WidgetLoading rows={4} />);

  if (state) return state;

  if (groups.late.length === 0 && groups.days.length === 0) {
    return (
      <WidgetEmpty icon={<CalendarCheck2 className="size-5" />}>
        Nothing dated in the next {days} days.
      </WidgetEmpty>
    );
  }

  return (
    <motion.ol
      variants={list}
      initial="hidden"
      animate="shown"
      className="timeline relative flex flex-col gap-4 pl-5"
    >
      {groups.late.length > 0 && (
        <motion.li variants={row} className="relative">
          <span className="timeline-node" data-late aria-hidden="true" />
          <p className="mb-1 flex items-baseline gap-2 text-xs">
            <span className="font-medium text-warning">Late</span>
            {groups.moreLate > 0 && (
              <span className="text-muted-foreground">and {groups.moreLate} more</span>
            )}
          </p>
          <ul className="-mx-3">
            {groups.late.map((entry) => (
              <AgendaLine
                key={`${entry.item.path}:${entry.field}`}
                entry={entry}
                meta={meta}
                trailing={relativeAge(entry.day, today)}
              />
            ))}
          </ul>
        </motion.li>
      )}
      {groups.days.map(([day, entries]) => {
        const away = daysBetween(today, day);

        return (
          <motion.li key={day} variants={row} className="relative">
            <span className="timeline-node" data-now={away <= 0 || undefined} aria-hidden="true" />
            <p className="mb-1 flex items-baseline gap-2 text-xs">
              <span className={cn("font-medium", away <= 0 ? "text-primary" : "text-foreground")}>
                {formatDay(day, today)}
              </span>
              <span className="text-muted-foreground">
                {away <= 0 ? "now" : away === 1 ? "in 1 day" : `in ${away} days`}
              </span>
            </p>
            <ul className="-mx-3">
              {entries.map((entry) => (
                <AgendaLine
                  key={`${entry.item.path}:${entry.field}`}
                  entry={entry}
                  meta={meta}
                  trailing={fieldLabel(entry.field)}
                />
              ))}
            </ul>
          </motion.li>
        );
      })}
    </motion.ol>
  );
}

/* ---- stale --------------------------------------------------------------------------------------- */

export function StaleWidget({ options, meta }: WidgetProps) {
  const today = useToday();
  const limit = num(options.limit, 5);

  const entries = (today.data?.stale ?? []).slice(0, limit);
  const state = queryState(today, <WidgetLoading rows={4} />);

  if (state) return state;

  if (entries.length === 0) {
    return (
      <WidgetEmpty icon={<Hourglass className="size-5" />}>Nothing is getting stale.</WidgetEmpty>
    );
  }

  return (
    <motion.ul variants={list} initial="hidden" animate="shown" className="-mx-3 flex flex-col">
      {entries.map((entry) => {
        const collection = meta.collections.find((item) => item.name === entry.item.collection);

        const limitDays =
          staleDays(
            collection?.fields.find((field) => field.name === entry.field)?.staleAfterDays ?? null,
            entry.item.fields,
          ) ?? 60;

        const ratio = Math.min(1, entry.ageDays / (limitDays * 4));

        const age =
          entry.ageDays > 365
            ? `${Math.floor(entry.ageDays / 365)}y`
            : entry.ageDays > 60
              ? `${Math.floor(entry.ageDays / 30)}mo`
              : `${entry.ageDays}d`;

        return (
          <motion.li key={entry.item.path} variants={row} className="group relative">
            <ItemLink
              item={entry.item}
              meta={meta}
              omitField={entry.field}
              trailing={<span className="text-xs tabular-nums text-warning">{age}</span>}
            />
            <span
              aria-hidden="true"
              ref={styleVars({ "--ratio": ratio })}
              className="stale-bar pointer-events-none absolute bottom-0.5 left-3 h-px"
            />
          </motion.li>
        );
      })}
    </motion.ul>
  );
}

/* ---- resurface ----------------------------------------------------------------------------------- */

function Excerpt({ node }: { node: GraphNode }) {
  const item = useItem(node.id);

  const text = item.data
    ? displayBody(item.data.body, item.data.title)
        .replace(/^#+\s.*$/gm, "")
        .replace(
          /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g,
          (_, target: string, alias?: string) => alias ?? target,
        )
        .replace(/[*_`>#-]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 180)
    : "";

  if (item.isPending) return <span className="widget-shimmer block h-3.5 w-4/5 rounded-full" />;

  return text ? (
    <p className="line-clamp-3 text-sm leading-relaxed text-subtle-foreground">
      {text.length >= 180 ? `${text}…` : text}
    </p>
  ) : null;
}

export function ResurfaceWidget({ options, meta }: WidgetProps) {
  const targets = useLinkTargets();
  const [spin, setSpin] = useState(0);
  const count = num(options.count, 3);
  const only = useStable(strings(options.collections));

  const picks = useMemo(() => {
    const pool = (targets.data ?? []).filter(
      (node) => only.length === 0 || only.includes(node.collection ?? "notes"),
    );

    const random = seeded(`${meta.today}:${spin}`);

    return pool
      .map((node) => ({ node, key: random() }))
      .toSorted((a, b) => a.key - b.key)
      .slice(0, count)
      .map((entry) => entry.node);
  }, [targets.data, only, meta.today, spin, count]);

  const state = queryState(targets, <WidgetLoading variant="block" />);

  if (state) return state;

  if (picks.length === 0) {
    return (
      <WidgetEmpty icon={<Shuffle className="size-5" />}>
        Nothing to resurface yet: notes you write show up here.
      </WidgetEmpty>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.ul
          key={spin}
          initial={{ opacity: 0, rotateX: -12, y: 12 }}
          animate={{ opacity: 1, rotateX: 0, y: 0 }}
          exit={{ opacity: 0, rotateX: 12, y: -12 }}
          className="flex flex-col gap-2.5"
        >
          {picks.map((node) => {
            const collection = meta.collections.find((entry) => entry.name === node.collection);

            return (
              <li key={node.id}>
                <Link
                  to="/items/$"
                  params={{ _splat: node.id }}
                  className="block rounded-2xl border bg-raised p-3.5 transition-colors hover:bg-raised-strong"
                >
                  <span className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <CollectionDot collection={collection} />
                    {collection?.label ?? "Note"}
                    {node.linkCount > 0 && <span>· {node.linkCount} links</span>}
                  </span>
                  <span className="mb-1 block text-sm font-medium">{node.title}</span>
                  {bool(options.excerpt, true) && <Excerpt node={node} />}
                </Link>
              </li>
            );
          })}
        </motion.ul>
      </AnimatePresence>
      <button
        type="button"
        onClick={() => setSpin((value) => value + 1)}
        className="widget-pill mt-auto self-start"
      >
        {spin % 2 ? <Dices className="size-3.5" /> : <Shuffle className="size-3.5" />}
        Shuffle
      </button>
    </div>
  );
}

/* ---- note ---------------------------------------------------------------------------------------- */

function NoteBody({
  path,
  resolve,
}: {
  path: string;
  resolve: (target: string) => { path: string; title: string } | null;
}) {
  const item = useItem(path);
  const state = queryState(item, <WidgetLoading rows={5} />);

  if (state || !item.data) return state;

  return (
    <div
      className="widget-prose"
      data-note-body
      // The card scrolls instead of growing with the note, so the keyboard must be able to reach it.
      role="region"
      aria-label={item.data.title}
      tabIndex={0}
    >
      <Markdown text={displayBody(item.data.body, item.data.title)} resolve={resolve} />
    </div>
  );
}

export function NoteWidget({ options, meta }: WidgetProps) {
  const { isPrivate, setPrivate } = usePrivateMode();
  const hidden = !isPrivate && Boolean(meta.hiddenCount);
  const targets = useLinkTargets();

  const wanted = str(options.note)
    .replace(/^\[\[|\]\]$/g, "")
    .trim();

  const node = targets.data?.find(
    (entry) => entry.slug === wanted || entry.id === wanted || entry.id === `${wanted}.md`,
  );

  const resolve = (target: string) => {
    const found = targets.data?.find(
      (entry) => entry.slug === target || entry.id === `${target}.md`,
    );

    return found ? { path: found.id, title: found.title } : null;
  };

  if (!wanted)
    return <WidgetEmpty icon={<Pin className="size-5" />}>Pick a note to pin here.</WidgetEmpty>;

  const state = queryState(targets, <WidgetLoading rows={5} />);

  if (state) return state;

  if (!node)
    return hidden ? (
      <WidgetEmpty
        icon={<Lock className="size-5" />}
        action={
          <button type="button" className="widget-pill" onClick={() => setPrivate(true)}>
            Show private files
          </button>
        }
      >
        “{wanted}” is private, or it is not in the vault.
      </WidgetEmpty>
    ) : (
      <WidgetEmpty icon={<Pin className="size-5" />}>No note called “{wanted}”.</WidgetEmpty>
    );

  return <NoteBody path={node.id} resolve={resolve} />;
}

/* ---- graph --------------------------------------------------------------------------------------- */

export function GraphWidget({ options, meta }: WidgetProps) {
  const graph = useGraph();
  const navigate = useNavigate();
  const [hover, setHover] = useState<string | null>(null);
  const only = useStable(strings(options.collections));
  const orphans = bool(options.orphans, false);

  const layout = useMemo(() => {
    if (!graph.data) return null;

    const nodes = graph.data.nodes.filter(
      (node) =>
        (only.length === 0 || only.includes(node.collection ?? "notes")) &&
        (orphans || node.linkCount > 0),
    );

    const ids = new Set(nodes.map((node) => node.id));

    return layoutGraph({
      nodes,
      edges: graph.data.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
    });
  }, [graph.data, only, orphans]);

  const state = queryState(graph, <WidgetLoading variant="block" />);

  if (state || !layout) return state;

  if (layout.nodes.length === 0) {
    return (
      <WidgetEmpty icon={<Network className="size-5" />}>
        No linked notes yet: a [[link]] between two notes draws the first line.
      </WidgetEmpty>
    );
  }

  const position = new Map(layout.nodes.map((node) => [node.id, node]));
  const hovered = hover ? position.get(hover) : undefined;

  const neighbours = new Set(
    hover
      ? layout.edges.flatMap((edge) =>
          edge.source === hover ? [edge.target] : edge.target === hover ? [edge.source] : [],
        )
      : [],
  );

  return (
    <div className="relative h-full min-h-56">
      <svg
        viewBox={`${layout.bounds.x} ${layout.bounds.y} ${layout.bounds.width} ${layout.bounds.height}`}
        className="absolute inset-0 size-full"
        role="group"
        aria-label={`Graph of ${layout.nodes.length} notes`}
      >
        <g>
          {layout.edges.map((edge) => {
            const a = position.get(edge.source);
            const b = position.get(edge.target);

            if (!a || !b) return null;
            const lit = hover !== null && (edge.source === hover || edge.target === hover);

            return (
              <line
                key={`${edge.source}-${edge.target}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                className="graph-edge"
                data-lit={lit || undefined}
              />
            );
          })}
        </g>
        <g>
          {layout.nodes.map((node, index) => {
            const collection = meta.collections.find((entry) => entry.name === node.collection);
            const dim = hover !== null && hover !== node.id && !neighbours.has(node.id);

            return (
              <circle
                key={node.id}
                cx={node.x}
                cy={node.y}
                r={Math.max(4, node.radius * 1.1)}
                ref={styleVars({ "--i": index })}
                className="graph-node"
                data-tone={collection?.color ?? "white"}
                data-dim={dim || undefined}
                role="link"
                tabIndex={0}
                aria-label={node.title}
                onPointerEnter={() => setHover(node.id)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(node.id)}
                onBlur={() => setHover(null)}
                onClick={() => void navigate({ to: "/items/$", params: { _splat: node.id } })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    void navigate({ to: "/items/$", params: { _splat: node.id } });
                  }
                }}
              />
            );
          })}
        </g>
      </svg>
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 flex items-end gap-2 text-xs">
        <span
          aria-live="polite"
          className="max-w-full truncate rounded-full bg-popover px-2.5 py-1 text-subtle-foreground"
        >
          {hovered ? hovered.title : `${layout.nodes.length} notes · ${layout.edges.length} links`}
        </span>
      </div>
    </div>
  );
}

/* ---- activity ------------------------------------------------------------------------------------ */

const monthName = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

function startAtEnd(element: HTMLElement | null) {
  if (element) element.scrollLeft = element.scrollWidth;
}

export function ActivityWidget({ options }: WidgetProps) {
  const days = num(options.days, 182);
  const activity = useActivity(days);
  const data = useMemo(() => activity.data ?? [], [activity.data]);

  const stats = useMemo(() => {
    const total = data.reduce((sum, day) => sum + day.count, 0);
    const active = data.filter((day) => day.count > 0).length;
    let streak = 0;

    // Today without a change yet does not break the streak that ended yesterday.
    for (let index = data.length - 1; index >= 0; index -= 1) {
      if ((data[index]?.count ?? 0) > 0) streak += 1;
      else if (index !== data.length - 1) break;
    }

    let best = 0;
    let run = 0;

    for (const day of data) {
      run = day.count > 0 ? run + 1 : 0;
      best = Math.max(best, run);
    }

    const max = Math.max(1, ...data.map((day) => day.count));

    return { total, active, streak, best, max };
  }, [data]);

  const state = queryState(activity, <WidgetLoading variant="block" />);

  if (state) return state;

  const firstWeekday = data[0] ? (new Date(`${data[0].date}T00:00:00Z`).getUTCDay() + 6) % 7 : 0;

  const cells: Array<(typeof data)[number] | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...data,
  ];

  const weeks = Math.ceil(cells.length / 7);

  // A month's name sits above the first column holding its first day.
  const months = Array.from({ length: weeks }, (_, week) => {
    const first = cells
      .slice(week * 7, week * 7 + 7)
      .find((day) => day !== null && day.date.endsWith("-01"));

    return first ? monthName.format(new Date(`${first.date}T00:00:00Z`)) : "";
  });

  const level = (count: number) =>
    count === 0 ? 0 : Math.min(4, Math.ceil((count / stats.max) * 4));

  const summary = `${stats.total} changes on ${stats.active} of the last ${data.length} days; current streak ${stats.streak} days, best ${stats.best}.`;

  return (
    <div className="flex h-full flex-col gap-4">
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {(
          [
            ["changes", stats.total],
            ["active days", stats.active],
            ["day streak", stats.streak],
            ["best streak", stats.best],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex flex-row-reverse items-baseline gap-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-display text-2xl font-light tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div
        className="overflow-x-auto pb-1"
        role="region"
        aria-label="Activity heatmap"
        tabIndex={0}
        // The newest days are on the right: a narrow screen starts there.
        ref={startAtEnd}
      >
        <div
          role="img"
          aria-label={summary}
          className="heatmap"
          ref={styleVars({ "--weeks": weeks })}
        >
          <span aria-hidden="true" />
          <div aria-hidden="true" className="heatmap-months">
            {months.map((month, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- one label slot per week column
              <span key={index}>{month}</span>
            ))}
          </div>
          <div aria-hidden="true" className="heatmap-days">
            <span />
            <span>Tue</span>
            <span />
            <span>Thu</span>
            <span />
            <span>Sat</span>
            <span />
          </div>
          <div className="heatmap-grid">
            {cells.map((day, index) =>
              day ? (
                <span
                  key={day.date}
                  className="heatmap-cell"
                  data-level={level(day.count)}
                  data-tip={`${day.date}: ${day.count} ${day.count === 1 ? "change" : "changes"}`}
                />
              ) : (
                // oxlint-disable-next-line react/no-array-index-key -- leading padding cells
                <span key={`pad-${index}`} className="heatmap-cell" data-pad />
              ),
            )}
          </div>
        </div>
      </div>
      <p
        aria-hidden="true"
        className="mt-auto flex items-center justify-end gap-1.5 text-2xs text-muted-foreground"
      >
        Less
        {[0, 1, 2, 3, 4].map((value) => (
          <span key={value} className="heatmap-cell size-2.5" data-level={value} />
        ))}
        More
      </p>
    </div>
  );
}
