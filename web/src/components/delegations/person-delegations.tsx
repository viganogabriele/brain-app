import "./delegations.css";

import {
  delegationsForItemPath,
  formatTeamLabel,
  isDelegationOpen,
  sortDelegations,
  type DelegationItem,
  type ItemDetail,
} from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ClipboardList } from "lucide-react";
import { useMemo, useState } from "react";

import { useDelegations } from "../../lib/queries.ts";
import { Button } from "../ui/button.tsx";
import { IconBadge } from "../ui/icon-badge.tsx";
import { DelegationDetailDialog } from "./delegation-detail.tsx";
import { DelegationRow } from "./delegation-row.tsx";

export function PersonDelegations({ item, today }: { item: ItemDetail; today: string }) {
  const query = useDelegations();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const register = query.data;

  const { leading, contributing, assigned, openWorkload } = useMemo(() => {
    if (!register?.found) {
      return {
        leading: [],
        contributing: [],
        assigned: [],
        openWorkload: {
          total: 0,
          inProgress: 0,
          waiting: 0,
          planned: 0,
          teams: new Array<string>(),
        },
      };
    }

    const grouped = delegationsForItemPath(register.items, item.path);
    const leadingSorted = sortDelegations(grouped.leading, today);
    const contributingSorted = sortDelegations(grouped.contributing, today);
    const assignedSorted = sortDelegations(grouped.assigned, today);

    const openById = new Map<string, DelegationItem>();

    for (const entry of [...leadingSorted, ...contributingSorted]) {
      if (isDelegationOpen(entry.status)) openById.set(entry.id, entry);
    }

    const openList = [...openById.values()];

    const teams = [...new Set(openList.map((entry) => entry.team))].toSorted((left, right) =>
      formatTeamLabel(left).localeCompare(formatTeamLabel(right), "it"),
    );

    return {
      leading: leadingSorted,
      contributing: contributingSorted,
      assigned: assignedSorted,
      openWorkload: {
        total: openList.length,
        inProgress: openList.filter((entry) => entry.status === "in_progress").length,
        waiting: openList.filter((entry) => entry.status === "waiting").length,
        planned: openList.filter((entry) => entry.status === "planned").length,
        teams,
      },
    };
  }, [register, item.path, today]);

  if (leading.length === 0 && contributing.length === 0 && assigned.length === 0) return null;

  const selected: DelegationItem | null = selectedId
    ? (register?.items.find((entry) => entry.id === selectedId) ?? null)
    : null;

  const total = new Set([
    ...leading.map((e) => e.id),
    ...contributing.map((e) => e.id),
    ...assigned.map((e) => e.id),
  ]).size;

  return (
    <section
      data-delegations-section
      className="surface-panel space-y-5 p-6"
      aria-label="Incarichi"
    >
      <div data-delegations-section-header>
        <div data-delegations-section-title>
          <IconBadge icon={ClipboardList} tone="muted" size="sm" />
          <div className="min-w-0">
            <h2 className="text-base font-medium">Incarichi</h2>
            <p className="text-xs text-muted-foreground">
              {total} {total === 1 ? "incarico collegato" : "incarichi collegati"} dal registro del
              vault
            </p>
          </div>
        </div>

        <Button asChild variant="ghost" size="sm">
          <Link to="/delegations" search={{ person: `path:${item.path}` }}>
            Apri in Incarichi
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </Button>
      </div>

      {openWorkload.total === 0 ? (
        <p data-workload-empty>Nessun incarico aperto registrato</p>
      ) : (
        <div data-workload-status-summary>
          {openWorkload.teams.map((team) => (
            <span key={team} data-delegation-pill data-team={team}>
              {formatTeamLabel(team)}
            </span>
          ))}
          {openWorkload.inProgress > 0 && (
            <span data-delegation-pill data-status="in_progress">
              {openWorkload.inProgress} in corso
            </span>
          )}
          {openWorkload.waiting > 0 && (
            <span data-delegation-pill data-status="waiting">
              {openWorkload.waiting} in attesa
            </span>
          )}
          {openWorkload.planned > 0 && (
            <span data-delegation-pill data-status="planned">
              {openWorkload.planned} {openWorkload.planned === 1 ? "pianificato" : "pianificati"}
            </span>
          )}
        </div>
      )}

      <div data-delegation-groups>
        <div data-person-delegation-group aria-label="Guida">
          <div data-delegation-group-header>
            <span data-delegation-group-dot data-tone="open" aria-hidden="true" />
            <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
              Guida
            </h3>
            <span className="text-xs tabular-nums text-muted-foreground">{leading.length}</span>
          </div>
          {leading.length > 0 ? (
            <ul data-delegation-list>
              {leading.map((entry) => (
                <DelegationRow
                  key={entry.id}
                  delegation={entry}
                  today={today}
                  compact
                  onSelect={(clicked) => setSelectedId(clicked.id)}
                />
              ))}
            </ul>
          ) : (
            <p className="px-1 text-xs text-muted-foreground">Nessun incarico come referente.</p>
          )}
        </div>

        <div data-person-delegation-group aria-label="Contribuisce">
          <div data-delegation-group-header>
            <span data-delegation-group-dot data-tone="history" aria-hidden="true" />
            <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
              Contribuisce
            </h3>
            <span className="text-xs tabular-nums text-muted-foreground">
              {contributing.length}
            </span>
          </div>
          {contributing.length > 0 ? (
            <ul data-delegation-list>
              {contributing.map((entry) => (
                <DelegationRow
                  key={entry.id}
                  delegation={entry}
                  today={today}
                  compact
                  onSelect={(clicked) => setSelectedId(clicked.id)}
                />
              ))}
            </ul>
          ) : (
            <p className="px-1 text-xs text-muted-foreground">
              Nessun incarico come collaboratore.
            </p>
          )}
        </div>

        {assigned.length > 0 && (
          <div data-person-delegation-group aria-label="Assegnati ad altri">
            <div data-delegation-group-header>
              <span data-delegation-group-dot aria-hidden="true" />
              <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                Assegnati ad altri
              </h3>
              <span className="text-xs tabular-nums text-muted-foreground">{assigned.length}</span>
            </div>
            <ul data-delegation-list>
              {assigned.map((entry) => (
                <DelegationRow
                  key={entry.id}
                  delegation={entry}
                  today={today}
                  compact
                  onSelect={(clicked) => setSelectedId(clicked.id)}
                />
              ))}
            </ul>
          </div>
        )}
      </div>

      <DelegationDetailDialog
        delegation={selected}
        today={today}
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        fromPersonView
      />
    </section>
  );
}
