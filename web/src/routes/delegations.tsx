import "../components/delegations/delegations.css";

import {
  DELEGATION_STATUSES,
  DelegationStatusSchema,
  buildPersonWorkloads,
  delegationInvolvesPerson,
  delegationUrgency,
  formatTeamLabel,
  isDelegationOpen,
  isDelegationUrgent,
  isSelfAssignedDelegation,
  sortDelegations,
  type DelegationItem,
} from "@brain/shared";
import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, ClipboardList, Eye, List, RotateCcw, Search, Users } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { z } from "zod";

import { ReadState } from "../components/collection/read-state.tsx";
import { DelegationDetailDialog } from "../components/delegations/delegation-detail.tsx";
import {
  DELEGATION_STATUS_META,
  buildPersonOptions,
  buildTeamOptions,
  personRefLabel,
} from "../components/delegations/delegation-meta.ts";
import { DelegationRow } from "../components/delegations/delegation-row.tsx";
import { PersonWorkloadView } from "../components/delegations/person-workload.tsx";
import { typing } from "../components/shell/shortcuts.tsx";
import { Button } from "../components/ui/button.tsx";
import { Card, CardContent, CardHeader } from "../components/ui/card.tsx";
import { Disclosure } from "../components/ui/disclosure.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { IconBadge } from "../components/ui/icon-badge.tsx";
import { Input } from "../components/ui/input.tsx";
import { PageHeader } from "../components/ui/page-header.tsx";
import { SectionLabel } from "../components/ui/section-label.tsx";
import { SelectField } from "../components/ui/select-field.tsx";
import { usePrivateMode } from "../lib/private-mode.tsx";
import { useDelegations, useMeta } from "../lib/queries.ts";

const ScopeSchema = z.enum(["open", "history", "all"]);
const ViewModeSchema = z.enum(["list", "people"]);

type ScopeFilter = z.infer<typeof ScopeSchema>;

type ViewMode = z.infer<typeof ViewModeSchema>;

const DelegationsSearchSchema = z.object({
  view: ViewModeSchema.optional(),
  team: z.string().optional(),
  person: z.string().optional(),
  status: DelegationStatusSchema.optional(),
  scope: ScopeSchema.optional(),
  q: z.string().optional(),
  id: z.string().optional(),
});

export const Route = createFileRoute("/delegations")({
  component: DelegationsPage,
  validateSearch: DelegationsSearchSchema,
});

const SCOPE_TABS: Array<{ value: ScopeFilter; label: string }> = [
  { value: "open", label: "Aperti" },
  { value: "history", label: "Storico" },
  { value: "all", label: "Tutti" },
];

function DelegationsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const query = useDelegations();
  const meta = useMeta();
  const { isPrivate, setPrivate } = usePrivateMode();
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.defaultPrevented ||
        typing(event.target)
      ) {
        return;
      }

      event.preventDefault();
      searchInputRef.current?.focus();
    };

    window.addEventListener("keydown", keydown);

    return () => window.removeEventListener("keydown", keydown);
  }, []);

  const view: ViewMode = search.view ?? "list";
  const scope: ScopeFilter = search.scope ?? "open";
  const teamFilter = search.team ?? "";
  const personFilter = search.person ?? "";
  const statusFilter = search.status ?? "";
  const textQuery = search.q ?? "";
  const selectedId = search.id ?? null;
  const today = meta.data?.today ?? new Date().toLocaleDateString("en-CA");

  const register = query.data;
  const all = useMemo(() => register?.items ?? [], [register?.items]);
  const warnings = useMemo(() => register?.warnings ?? [], [register?.warnings]);

  const teamOptions = useMemo(() => buildTeamOptions(all), [all]);
  const personOptions = useMemo(() => buildPersonOptions(all), [all]);

  function updateSearch(patch: Partial<z.infer<typeof DelegationsSearchSchema>>) {
    void navigate({
      replace: true,
      search: (prev) => {
        const next = { ...prev, ...patch };

        return {
          view: next.view && next.view !== "list" ? next.view : undefined,
          team: next.team || undefined,
          person: next.person || undefined,
          status: next.status || undefined,
          scope: next.scope && next.scope !== "open" ? next.scope : undefined,
          q: next.q || undefined,
          id: next.id || undefined,
        };
      },
    });
  }

  const openAll = useMemo(() => all.filter((entry) => isDelegationOpen(entry.status)), [all]);
  const historyAll = useMemo(() => all.filter((entry) => !isDelegationOpen(entry.status)), [all]);

  const inProgressAll = useMemo(
    () => openAll.filter((entry) => entry.status === "in_progress"),
    [openAll],
  );

  const plannedAll = useMemo(
    () => openAll.filter((entry) => entry.status === "planned"),
    [openAll],
  );

  const overdueAll = useMemo(
    () => openAll.filter((entry) => delegationUrgency(entry, today).urgency === "overdue"),
    [openAll, today],
  );

  const soonAll = useMemo(
    () =>
      openAll.filter((entry) => {
        const urgency = delegationUrgency(entry, today).urgency;

        return urgency === "due_today" || urgency === "due_soon";
      }),
    [openAll, today],
  );

  const byNonTeamFilters = useMemo(
    () =>
      all.filter((entry) => {
        if (personFilter && !delegationInvolvesPerson(entry, personFilter)) return false;

        if (statusFilter && entry.status !== statusFilter) return false;

        if (textQuery.trim()) {
          const needle = textQuery.trim().toLowerCase();

          const peopleText = [
            entry.lead.kind === "self" ? "self tu" : entry.lead.label,
            ...entry.contributors.map((person) =>
              person.kind === "self" ? "self tu" : person.label,
            ),
            entry.assignedBy
              ? entry.assignedBy.kind === "self"
                ? "self tu"
                : entry.assignedBy.label
              : "",
            isSelfAssignedDelegation(entry) ? "autonomo preso in carico autonomamente" : "",
          ].join(" ");

          const haystack = [
            entry.id,
            entry.team,
            formatTeamLabel(entry.team),
            entry.title,
            peopleText,
            entry.nextStep ?? "",
            entry.result ?? "",
          ]
            .join(" ")
            .toLowerCase();

          if (!haystack.includes(needle)) return false;
        }

        return true;
      }),
    [all, personFilter, statusFilter, textQuery],
  );

  const byFacetFilters = useMemo(
    () =>
      teamFilter ? byNonTeamFilters.filter((entry) => entry.team === teamFilter) : byNonTeamFilters,
    [byNonTeamFilters, teamFilter],
  );

  const teamQuickCounts = useMemo(() => {
    const counts = new Map<string, number>();

    const source =
      view === "people"
        ? openAll
        : byNonTeamFilters.filter((entry) => {
            if (scope === "open") return isDelegationOpen(entry.status);

            if (scope === "history") return !isDelegationOpen(entry.status);

            return true;
          });

    for (const entry of source) {
      counts.set(entry.team, (counts.get(entry.team) ?? 0) + 1);
    }

    return { total: source.length, byTeam: counts };
  }, [byNonTeamFilters, openAll, scope, view]);

  const allWorkloads = useMemo(
    () => buildPersonWorkloads(all, today, { team: teamFilter || undefined }),
    [all, today, teamFilter],
  );

  const visibleWorkloads = useMemo(
    () =>
      allWorkloads.filter((entry) => {
        if (personFilter && entry.key !== personFilter) return false;

        if (textQuery.trim()) {
          const needle = textQuery.trim().toLowerCase();

          const haystack = [
            personRefLabel(entry.person),
            entry.person.kind === "self" ? "self tu" : entry.person.slug,
            ...entry.teams.flatMap((team) => [team, formatTeamLabel(team)]),
            ...entry.openItems.flatMap((item) => [item.title, item.id, item.nextStep ?? ""]),
          ]
            .join(" ")
            .toLowerCase();

          if (!haystack.includes(needle)) return false;
        }

        return true;
      }),
    [allWorkloads, personFilter, textQuery],
  );

  const scopeCounts: Record<ScopeFilter, number> = useMemo(
    () => ({
      open: byFacetFilters.filter((entry) => isDelegationOpen(entry.status)).length,
      history: byFacetFilters.filter((entry) => !isDelegationOpen(entry.status)).length,
      all: byFacetFilters.length,
    }),
    [byFacetFilters],
  );

  const visible = useMemo(
    () =>
      sortDelegations(
        byFacetFilters.filter((entry) => {
          if (scope === "open") return isDelegationOpen(entry.status);

          if (scope === "history") return !isDelegationOpen(entry.status);

          return true;
        }),
        today,
      ),
    [byFacetFilters, scope, today],
  );

  const urgentVisible = useMemo(
    () => visible.filter((entry) => isDelegationUrgent(delegationUrgency(entry, today).urgency)),
    [visible, today],
  );

  const nonUrgentVisible = useMemo(
    () => visible.filter((entry) => !isDelegationUrgent(delegationUrgency(entry, today).urgency)),
    [visible, today],
  );

  const hasFilters = Boolean(teamFilter || personFilter || statusFilter || textQuery.trim());

  const selected: DelegationItem | null = selectedId
    ? (all.find((entry) => entry.id === selectedId) ?? null)
    : null;

  function renderList(entries: DelegationItem[]) {
    return (
      <ul data-delegation-list>
        {entries.map((entry) => (
          <DelegationRow
            key={entry.id}
            delegation={entry}
            today={today}
            onSelect={(clicked) => updateSearch({ id: clicked.id })}
          />
        ))}
      </ul>
    );
  }

  function handleScopeChange(nextScope: ScopeFilter) {
    let nextStatus = search.status;

    if (nextStatus) {
      const openStatus = isDelegationOpen(nextStatus);

      if ((nextScope === "open" && !openStatus) || (nextScope === "history" && openStatus)) {
        nextStatus = undefined;
      }
    }

    updateSearch({ scope: nextScope, status: nextStatus });
  }

  function handleStatusChange(value: string) {
    const parsed = DelegationStatusSchema.safeParse(value);

    if (!parsed.success) {
      updateSearch({ status: undefined });

      return;
    }

    const nextStatus = parsed.data;
    const openStatus = isDelegationOpen(nextStatus);
    let nextScope = scope;

    if (scope === "open" && !openStatus) nextScope = "history";
    else if (scope === "history" && openStatus) nextScope = "open";

    updateSearch({ status: nextStatus, scope: nextScope });
  }

  return (
    <div data-delegations-page className="page-content">
      <div data-delegations-intro>
        <SectionLabel>Registro del vault · sola lettura</SectionLabel>
        <PageHeader
          title="Incarichi"
          count={openAll.length}
          description={
            register?.found && all.length > 0 ? (
              <span data-delegations-summary>
                {overdueAll.length > 0 && (
                  <span data-tone="overdue">
                    {overdueAll.length} {overdueAll.length === 1 ? "scaduto" : "scaduti"}
                  </span>
                )}
                {soonAll.length > 0 && <span data-tone="soon">{soonAll.length} in scadenza</span>}
                <span data-tone="open">
                  {openAll.length} {openAll.length === 1 ? "aperto" : "aperti"}
                </span>
                {inProgressAll.length > 0 && <span>{inProgressAll.length} in corso</span>}
                {plannedAll.length > 0 && (
                  <span>
                    {plannedAll.length} {plannedAll.length === 1 ? "pianificato" : "pianificati"}
                  </span>
                )}
                <span>{historyAll.length} in storico</span>
              </span>
            ) : (
              <>
                Deleghe e responsabilità lette dal registro nel vault,{" "}
                <span className="text-foreground">aggiornate al refresh.</span>
              </>
            )
          }
        />
      </div>

      <Card>
        <CardHeader>
          <div data-delegations-section-header>
            <div data-delegations-section-title>
              <IconBadge icon={view === "people" ? Users : ClipboardList} tone="muted" />
              <div className="min-w-0">
                <h2 className="text-lg font-medium">
                  {view === "people"
                    ? teamFilter
                      ? `Carico per persona · Team ${formatTeamLabel(teamFilter)}`
                      : "Carico per persona"
                    : teamFilter
                      ? `Team ${formatTeamLabel(teamFilter)}`
                      : "Tutti gli incarichi"}
                </h2>
                {register?.sources.length ? (
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {register.sources.join(", ")}
                  </p>
                ) : null}
              </div>
            </div>

            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  updateSearch({
                    team: undefined,
                    person: undefined,
                    status: undefined,
                    q: undefined,
                  })
                }
              >
                <RotateCcw aria-hidden="true" />
                Azzera filtri
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent>
          <div className="space-y-6">
            <ReadState
              pending={query.isPending}
              error={query.error}
              retry={() => void query.refetch()}
            />

            {!query.isPending && !query.isError && register && !register.found && (
              <EmptyState
                icon={ClipboardList}
                title="Nessun registro incarichi trovato"
                description={
                  isPrivate
                    ? "Nel vault configurato non è presente un file delegations.md con la tabella degli incarichi."
                    : "Nel vault visibile non è presente un registro incarichi. Se il file ha private: true nel frontmatter, attiva la modalità privata per consultarlo."
                }
                action={
                  !isPrivate ? (
                    <Button type="button" variant="outline" onClick={() => setPrivate(true)}>
                      <Eye aria-hidden="true" />
                      Mostra file privati
                    </Button>
                  ) : undefined
                }
              />
            )}

            {!query.isPending && !query.isError && register?.found && (
              <>
                <div className="space-y-3">
                  <div data-delegations-toolbar>
                    <div
                      data-delegations-scope-bar
                      role="group"
                      aria-label="Modalità vista incarichi"
                    >
                      <Button
                        type="button"
                        variant={view === "list" ? "secondary" : "ghost"}
                        size="sm"
                        aria-pressed={view === "list"}
                        onClick={() => updateSearch({ view: undefined })}
                      >
                        <List aria-hidden="true" className="size-3.5" />
                        Elenco
                      </Button>
                      <Button
                        type="button"
                        variant={view === "people" ? "secondary" : "ghost"}
                        size="sm"
                        aria-pressed={view === "people"}
                        onClick={() => updateSearch({ view: "people" })}
                      >
                        <Users aria-hidden="true" className="size-3.5" />
                        Carico per persona
                        <span data-delegations-scope-count aria-hidden="true">
                          {visibleWorkloads.length}
                        </span>
                      </Button>
                    </div>

                    {view === "list" && (
                      <div
                        data-delegations-scope-bar
                        role="group"
                        aria-label="Filtra incarichi per stato apertura"
                      >
                        {SCOPE_TABS.map((tab) => (
                          <Button
                            key={tab.value}
                            type="button"
                            variant={scope === tab.value ? "secondary" : "ghost"}
                            size="sm"
                            aria-pressed={scope === tab.value}
                            onClick={() => handleScopeChange(tab.value)}
                          >
                            {tab.label}
                            <span data-delegations-scope-count aria-hidden="true">
                              {scopeCounts[tab.value]}
                            </span>
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>

                  {teamOptions.length > 0 && (
                    <div data-delegations-team-bar role="group" aria-label="Filtri rapidi per team">
                      <Button
                        type="button"
                        variant={teamFilter === "" ? "secondary" : "outline"}
                        size="sm"
                        aria-pressed={teamFilter === ""}
                        onClick={() => updateSearch({ team: undefined })}
                      >
                        Tutti i team
                        <span data-delegations-scope-count aria-hidden="true">
                          {teamQuickCounts.total}
                        </span>
                      </Button>
                      {teamOptions.map((option) => (
                        <Button
                          key={option.value}
                          type="button"
                          variant={teamFilter === option.value ? "secondary" : "outline"}
                          size="sm"
                          aria-pressed={teamFilter === option.value}
                          onClick={() =>
                            updateSearch({
                              team: teamFilter === option.value ? undefined : option.value,
                            })
                          }
                        >
                          {option.label}
                          <span data-delegations-scope-count aria-hidden="true">
                            {teamQuickCounts.byTeam.get(option.value) ?? 0}
                          </span>
                        </Button>
                      ))}
                    </div>
                  )}

                  <div data-delegations-filters data-view={view}>
                    <Input
                      ref={searchInputRef}
                      type="search"
                      aria-label="Cerca incarichi"
                      placeholder={
                        view === "people"
                          ? "Cerca persona, team o incarico aperto…"
                          : "Cerca titolo, persona, prossimo passo, esito o ID…"
                      }
                      value={textQuery}
                      onChange={(event) => updateSearch({ q: event.target.value })}
                    />

                    <SelectField
                      label="Filtra per team"
                      value={teamFilter}
                      options={[{ value: "", label: "Tutti i team" }, ...teamOptions]}
                      onChange={(value) => updateSearch({ team: value || undefined })}
                    />

                    <SelectField
                      label="Filtra per persona"
                      value={personFilter}
                      options={[{ value: "", label: "Tutte le persone" }, ...personOptions]}
                      onChange={(value) => updateSearch({ person: value || undefined })}
                    />

                    {view === "list" && (
                      <SelectField
                        label="Filtra per stato"
                        value={statusFilter}
                        options={[
                          { value: "", label: "Tutti gli stati" },
                          ...DELEGATION_STATUSES.map((value) => ({
                            value,
                            label: DELEGATION_STATUS_META[value].label,
                          })),
                        ]}
                        onChange={handleStatusChange}
                      />
                    )}
                  </div>
                </div>

                {warnings.length > 0 && (
                  <section aria-label="Avvisi del registro" data-delegations-warnings>
                    <Disclosure
                      title={
                        <>
                          <AlertTriangle aria-hidden="true" className="size-4 text-warning" />
                          <span>
                            {warnings.length}{" "}
                            {warnings.length === 1 ? "avviso nel registro" : "avvisi nel registro"}
                          </span>
                        </>
                      }
                    >
                      <ul className="space-y-1.5 px-1 pb-2">
                        {warnings.map((warning, index) => (
                          <li
                            key={`${warning.sourcePath}-${warning.line ?? 0}-${warning.code}-${index}`}
                            data-delegation-warning-item
                          >
                            <span className="font-mono text-xs text-muted-foreground">
                              {warning.line !== null
                                ? `${warning.sourcePath}:${warning.line}`
                                : warning.sourcePath}
                            </span>
                            {warning.rowId && (
                              <span className="font-mono text-xs text-foreground">
                                [{warning.rowId}]
                              </span>
                            )}
                            <span>{warning.message}</span>
                          </li>
                        ))}
                      </ul>
                    </Disclosure>
                  </section>
                )}

                {view === "people" ? (
                  <PersonWorkloadView
                    workloads={visibleWorkloads}
                    today={today}
                    activeTeam={teamFilter}
                    hasFilters={Boolean(teamFilter || personFilter || textQuery.trim())}
                    onSelectDelegation={(clicked) => updateSearch({ id: clicked.id })}
                    onFilterPerson={(key) =>
                      updateSearch({
                        view: undefined,
                        person: key,
                        scope: undefined,
                        status: undefined,
                      })
                    }
                    onResetFilters={() =>
                      updateSearch({
                        team: undefined,
                        person: undefined,
                        status: undefined,
                        q: undefined,
                      })
                    }
                  />
                ) : visible.length === 0 ? (
                  <EmptyState
                    icon={hasFilters ? Search : ClipboardList}
                    title={
                      hasFilters
                        ? "Nessun incarico corrisponde ai filtri"
                        : scope === "history"
                          ? "Nessun incarico nello storico"
                          : scope === "open"
                            ? "Nessun incarico aperto registrato"
                            : "Registro incarichi vuoto"
                    }
                    description={
                      hasFilters
                        ? "Prova a modificare o azzerare i filtri per team, persona o stato."
                        : "Le righe valide presenti nel file delegations.md compaiono qui automaticamente."
                    }
                    action={
                      hasFilters ? (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() =>
                            updateSearch({
                              team: undefined,
                              person: undefined,
                              status: undefined,
                              q: undefined,
                            })
                          }
                        >
                          Azzera filtri
                        </Button>
                      ) : undefined
                    }
                  />
                ) : scope === "open" && urgentVisible.length > 0 ? (
                  <div data-delegation-groups>
                    <div data-delegation-group>
                      <div data-delegation-group-header>
                        <span data-delegation-group-dot data-tone="urgent" aria-hidden="true" />
                        <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                          In scadenza o scaduti
                        </h3>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {urgentVisible.length}
                        </span>
                      </div>
                      {renderList(urgentVisible)}
                    </div>

                    {nonUrgentVisible.length > 0 && (
                      <div data-delegation-group>
                        <div data-delegation-group-header>
                          <span data-delegation-group-dot data-tone="open" aria-hidden="true" />
                          <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                            Altri incarichi aperti
                          </h3>
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {nonUrgentVisible.length}
                          </span>
                        </div>
                        {renderList(nonUrgentVisible)}
                      </div>
                    )}
                  </div>
                ) : (
                  renderList(visible)
                )}
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <DelegationDetailDialog
        delegation={selected}
        today={today}
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) updateSearch({ id: undefined });
        }}
      />
    </div>
  );
}
