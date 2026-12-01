import { addDays, daysBetween, type GraphNode } from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CalendarCheck2,
  Dices,
  Hourglass,
  MessageCircle,
  Shuffle,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";

import { useChatDock } from "../../../lib/chat-dock.tsx";
import { useActivity } from "../../../lib/cockpit.tsx";
import { collectionDotClass } from "../../../lib/collections.ts";
import { formatDay } from "../../../lib/format.ts";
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
import { layoutGraph } from "../../graph/graph-model.ts";
import { Markdown, displayBody } from "../../markdown/markdown.tsx";
import {
  CollectionDot,
  ItemLink,
  WidgetEmpty,
  matchesWhere,
  seeded,
  sortItems,
  summaryText,
} from "./parts.tsx";
import { bool, num, record, str, strings, type WidgetProps } from "./types.ts";

const list = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.04 } },
};

const row = {
  hidden: { opacity: 0, y: 6 },
  shown: { opacity: 1, y: 0 },
};

/* ---- collection ---------------------------------------------------------------------------------- */

export function CollectionWidget({ options, meta }: WidgetProps) {
  const name = str(options.collection);
  const collection = meta.collections.find((entry) => entry.name === name);
  const items = useCollectionItems(name);
  const where = record(options.where);
  const limit = num(options.limit, 6);
  const display = str(options.display, "list");

  const shown = useMemo(
    () =>
      sortItems(
        (items.data ?? []).filter((item) => matchesWhere(item, where)),
        str(options.sort) || null,
      ).slice(0, limit),
    [items.data, where, options.sort, limit],
  );

  if (!collection) return <WidgetEmpty>Choose a collection in the settings.</WidgetEmpty>;

  if (items.data && shown.length === 0) {
    return <WidgetEmpty>Nothing in {collection.label} matches.</WidgetEmpty>;
  }

  if (display === "cards") {
    return (
      <motion.ul variants={list} initial="hidden" animate="shown" className="auto-grid gap-2.5">
        {shown.map((item) => (
          <motion.li key={item.path} variants={row}>
            <Link
              to="/items/$"
              params={{ _splat: item.path }}
              className="lift group flex h-full min-h-24 flex-col justify-between gap-3 rounded-2xl border bg-raised p-3.5 transition-colors hover:bg-raised-strong"
            >
              <span className="line-clamp-2 text-sm font-medium leading-snug">{item.title}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <span
                  className={cn("size-1.5 rounded-full", collectionDotClass[collection.color])}
                />
                <span className="truncate">
                  {summaryText(item, collection) || collection.label}
                </span>
                <ArrowUpRight className="ml-auto size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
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
          <ItemLink item={item} meta={meta} />
        </motion.li>
      ))}
    </motion.ul>
  );
}

/* ---- agenda -------------------------------------------------------------------------------------- */

export function AgendaWidget({ options, meta }: WidgetProps) {
  const days = num(options.days, 30);
  const from = meta.today;
  const to = addDays(meta.today, days);
  const agenda = useAgenda(from, to);
  const only = strings(options.collections);
  const limit = num(options.limit, 8);

  const groups = useMemo(() => {
    const entries = (agenda.data ?? [])
      .filter((entry) => !entry.done)
      .filter((entry) => only.length === 0 || only.includes(entry.item.collection ?? ""))
      .slice(0, limit);

    const byDay = new Map<string, typeof entries>();

    for (const entry of entries) byDay.set(entry.day, [...(byDay.get(entry.day) ?? []), entry]);

    return [...byDay];
  }, [agenda.data, only, limit]);

  if (agenda.data && groups.length === 0) {
    return (
      <WidgetEmpty icon={<CalendarCheck2 className="size-6 text-primary" />}>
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
      {groups.map(([day, entries]) => {
        const away = daysBetween(meta.today, day);

        return (
          <motion.li key={day} variants={row} className="relative">
            <span className="timeline-node" data-now={away <= 0 || undefined} aria-hidden="true" />
            <p className="mb-1 flex items-baseline gap-2 text-xs">
              <span className={cn("font-medium", away <= 0 ? "text-primary" : "text-foreground")}>
                {formatDay(day, meta.today)}
              </span>
              <span className="text-muted-foreground">
                {away <= 0 ? "now" : away === 1 ? "in 1 day" : `in ${away} days`}
              </span>
            </p>
            <ul className="-mx-3">
              {entries.map((entry) => (
                <li key={`${entry.item.path}:${entry.field}`}>
                  <ItemLink
                    item={entry.item}
                    meta={meta}
                    className="py-1.5"
                    trailing={
                      <span className="font-mono text-2xs text-muted-foreground">
                        {entry.field}
                      </span>
                    }
                  />
                </li>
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
  const chat = useChatDock();
  const limit = num(options.limit, 5);

  const prompt =
    str(options.prompt) || "What should I do about [[{slug}]]? It has not been touched in {age}.";

  const entries = (today.data?.stale ?? []).slice(0, limit);

  if (today.data && entries.length === 0) {
    return (
      <WidgetEmpty icon={<Hourglass className="size-6 text-primary" />}>
        Nothing is getting stale.
      </WidgetEmpty>
    );
  }

  return (
    <motion.ul variants={list} initial="hidden" animate="shown" className="-mx-3 flex flex-col">
      {entries.map((entry) => {
        const collection = meta.collections.find((item) => item.name === entry.item.collection);

        const limitDays =
          collection?.fields.find((field) => field.name === entry.field)?.staleAfterDays ?? 60;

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
              trailing={<span className="text-xs tabular-nums text-warning">{age}</span>}
            />
            <span
              aria-hidden="true"
              ref={styleVars({ "--ratio": ratio })}
              className="stale-bar pointer-events-none absolute bottom-0.5 left-3 h-px"
            />
            <button
              type="button"
              aria-label={`Ask about ${entry.item.title}`}
              className="absolute right-12 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-raised-strong text-subtle-foreground opacity-0 transition-opacity hover:text-primary group-hover:opacity-100 focus-visible:opacity-100"
              onClick={() =>
                chat.prefill(
                  prompt
                    .replaceAll("{slug}", entry.item.slug)
                    .replaceAll("{title}", entry.item.title)
                    .replaceAll("{age}", `${entry.ageDays} days`),
                  [entry.item.path],
                )
              }
            >
              <MessageCircle className="size-3.5" />
            </button>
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

  return text ? (
    <p className="line-clamp-3 text-sm leading-relaxed text-subtle-foreground">{text}…</p>
  ) : null;
}

export function ResurfaceWidget({ options, meta }: WidgetProps) {
  const targets = useLinkTargets();
  const [spin, setSpin] = useState(0);
  const count = num(options.count, 3);
  const only = strings(options.collections);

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

  if (targets.data && picks.length === 0)
    return <WidgetEmpty>Nothing to resurface yet.</WidgetEmpty>;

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
        className="mt-auto inline-flex items-center gap-2 self-start rounded-full px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-raised hover:text-foreground"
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

  if (!item.data) return null;

  return (
    <div className="widget-prose">
      <Markdown text={displayBody(item.data.body, item.data.title)} resolve={resolve} />
    </div>
  );
}

export function NoteWidget({ options }: WidgetProps) {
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

  if (!wanted) return <WidgetEmpty>Pick a note to pin here.</WidgetEmpty>;

  if (targets.data && !node) return <WidgetEmpty>No note called “{wanted}”.</WidgetEmpty>;

  return node ? <NoteBody path={node.id} resolve={resolve} /> : null;
}

/* ---- graph --------------------------------------------------------------------------------------- */

export function GraphWidget({ options, meta }: WidgetProps) {
  const graph = useGraph();
  const navigate = useNavigate();
  const [hover, setHover] = useState<string | null>(null);
  const only = strings(options.collections);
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

  if (!layout) return null;

  if (layout.nodes.length === 0) return <WidgetEmpty>No linked notes yet.</WidgetEmpty>;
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
        role="img"
        aria-label={`Graph of ${layout.nodes.length} notes`}
      >
        <g>
          {layout.edges.map((edge, index) => {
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
                ref={styleVars({ "--d": `${(index * 0.37) % 6}s` })}
                className="graph-edge"
                data-lit={lit || undefined}
                data-signal={index % 5 === 0 || undefined}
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
                onPointerEnter={() => setHover(node.id)}
                onPointerLeave={() => setHover(null)}
                onClick={() => void navigate({ to: "/items/$", params: { _splat: node.id } })}
              >
                <title>{node.title}</title>
              </circle>
            );
          })}
        </g>
      </svg>
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 flex items-end justify-between gap-2 text-xs">
        <span className="rounded-full bg-popover/80 px-2.5 py-1 text-subtle-foreground backdrop-blur">
          {hovered ? hovered.title : `${layout.nodes.length} notes · ${layout.edges.length} links`}
        </span>
        <Link
          to="/graph"
          className="pointer-events-auto rounded-full bg-popover/80 px-2.5 py-1 text-muted-foreground backdrop-blur hover:text-foreground"
        >
          Open graph →
        </Link>
      </div>
    </div>
  );
}

/* ---- activity ------------------------------------------------------------------------------------ */

export function ActivityWidget({ options }: WidgetProps) {
  const days = num(options.days, 182);
  const activity = useActivity(days);
  const data = useMemo(() => activity.data ?? [], [activity.data]);

  const stats = useMemo(() => {
    const total = data.reduce((sum, day) => sum + day.count, 0);
    const active = data.filter((day) => day.count > 0).length;
    let streak = 0;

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

  if (!activity.data) return <div className="h-28" />;
  const firstWeekday = data[0] ? (new Date(`${data[0].date}T00:00:00Z`).getUTCDay() + 6) % 7 : 0;

  const cells: Array<(typeof data)[number] | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...data,
  ];

  const level = (count: number) =>
    count === 0 ? 0 : Math.min(4, Math.ceil((count / stats.max) * 4));

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        {(
          [
            ["changes", stats.total],
            ["active days", stats.active],
            ["day streak", stats.streak],
            ["best streak", stats.best],
          ] as const
        ).map(([label, value]) => (
          <p key={label} className="flex items-baseline gap-2">
            <span className="font-display text-2xl font-light tabular-nums">{value}</span>
            <span className="text-xs text-muted-foreground">{label}</span>
          </p>
        ))}
      </div>
      <div className="overflow-x-auto pb-1">
        <div className="heatmap-grid">
          {cells.map((day, index) =>
            day ? (
              <span
                key={day.date}
                ref={styleVars({ "--i": Math.floor(index / 7) })}
                className="heatmap-cell"
                data-level={level(day.count)}
                title={`${day.date}: ${day.count} ${day.count === 1 ? "change" : "changes"}`}
              />
            ) : (
              // eslint-disable-next-line react/no-array-index-key -- leading padding cells
              <span key={`pad-${index}`} className="heatmap-cell" data-pad />
            ),
          )}
        </div>
      </div>
    </div>
  );
}
