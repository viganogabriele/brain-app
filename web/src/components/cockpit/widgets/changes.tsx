import type { Commit } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { GitCommitHorizontal, Undo2 } from "lucide-react";
import { motion } from "motion/react";
import { useMemo } from "react";

import { useUndo } from "../../../lib/ops.ts";
import { useChanges, useLinkTargets } from "../../../lib/queries.ts";
import { OriginBadge } from "../../ui/origin-badge.tsx";
import { WidgetEmpty, WidgetLoading, queryState } from "./parts.tsx";
import { num, str, type WidgetProps } from "./types.ts";

const absolute = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

/** "just now", "12 min ago", "3 h ago", "yesterday", "5 days ago", then the date. */
export function sinceText(iso: string, now: number): string {
  const time = Date.parse(iso);

  if (Number.isNaN(time)) return iso;
  const minutes = Math.max(0, Math.round((now - time) / 60_000));

  if (minutes < 1) return "just now";

  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);

  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);

  if (days === 1) return "yesterday";

  if (days < 30) return `${days} days ago`;

  return absolute.format(time);
}

function UndoCommit({ commit }: { commit: Commit }) {
  const undo = useUndo();

  return (
    <button
      type="button"
      aria-label={`Undo ${commit.subject}`}
      data-tip="Undo this change (a new commit reverts it)"
      aria-busy={undo.isPending}
      disabled={undo.isPending}
      onClick={() => undo.mutate({ commit: commit.hash })}
      className="widget-pill hover-reveal shrink-0 disabled:opacity-50"
    >
      <Undo2 className="size-3.5" />
      {undo.isPending ? "Undoing…" : "Undo"}
    </button>
  );
}

const row = {
  hidden: { opacity: 0, y: 6 },
  shown: { opacity: 1, y: 0 },
};

export function ChangesWidget({ options }: WidgetProps) {
  const changes = useChanges();
  const targets = useLinkTargets();
  const limit = num(options.limit, 6);
  const only = str(options.origin);
  // Render-time clock: the list re-renders whenever a commit lands, which is when ages matter.
  const now = Date.now();

  const shown = useMemo(
    () => (changes.data ?? []).filter((commit) => !only || commit.origin === only).slice(0, limit),
    [changes.data, only, limit],
  );

  const state = queryState(changes, <WidgetLoading rows={4} />);

  if (state) return state;

  if (shown.length === 0) {
    return (
      <WidgetEmpty icon={<GitCommitHorizontal className="size-5" />}>
        {only ? `No ${only} changes yet.` : "No changes yet."}
      </WidgetEmpty>
    );
  }

  return (
    <motion.ol
      initial="hidden"
      animate="shown"
      transition={{ staggerChildren: 0.04 }}
      className="-mx-3 flex flex-col"
    >
      {shown.map((commit) => {
        const first = commit.files[0];
        const node = first ? targets.data?.find((entry) => entry.id === first) : undefined;

        return (
          <motion.li
            key={commit.hash}
            variants={row}
            className="group flex min-h-11 items-center gap-3 rounded-2xl px-3 py-2 transition-colors hover:bg-raised"
          >
            <span className="flex w-20 shrink-0">
              <OriginBadge origin={commit.origin} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm" data-tip={commit.subject}>
                {/* The badge already says where it came from. */}
                {commit.subject.replace(/^(app|agent|sync|external):\s*/, "")}
              </p>
              <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <time dateTime={commit.date} data-tip={absolute.format(Date.parse(commit.date))}>
                  {sinceText(commit.date, now)}
                </time>
                {first && (
                  <>
                    <span aria-hidden="true">·</span>
                    {node ? (
                      <Link
                        to="/items/$"
                        params={{ _splat: node.id }}
                        className="truncate font-mono hover:text-foreground"
                      >
                        {first}
                      </Link>
                    ) : (
                      <span className="truncate font-mono">{first}</span>
                    )}
                    {commit.files.length > 1 && (
                      <span className="shrink-0">+{commit.files.length - 1}</span>
                    )}
                  </>
                )}
              </p>
            </div>
            {commit.undoable && <UndoCommit commit={commit} />}
          </motion.li>
        );
      })}
    </motion.ol>
  );
}
