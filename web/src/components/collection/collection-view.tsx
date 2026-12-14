import "./collection.css";
import { staleDays, daysBetween, lastDay, parseVaultDate, type Collection } from "@brain/shared";
import {
  CalendarDays,
  Columns3,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Table2,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useCollectionItems, useLinkTargets } from "../../lib/queries.ts";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { SelectField } from "../ui/select-field.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import { NewItemDialog } from "../edit/new-item-dialog.tsx";
import { fieldText } from "../fields/field-value-view.tsx";
import { CollectionCalendar } from "./calendar.tsx";
import { CollectionBoard } from "./collection-board.tsx";
import { CollectionOverview } from "./collection-overview.tsx";
import { CollectionTable } from "./collection-table.tsx";
import {
  fieldLabel,
  followUpField,
  isEventCollection,
  isPlaceholder,
  isPublication,
  visibleFields,
} from "./presentation.ts";
import { Conditions } from "./conditions.tsx";
import { conditionsOf, supportedViews, visibleItems, type CollectionSearch } from "./model.ts";
import { ReadState } from "./read-state.tsx";
import { CollectionIdentity } from "./collection-identity.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { SectionLabel } from "../ui/section-label.tsx";

export function CollectionView({
  collection,
  today,
  search,
  onSearch,
}: {
  collection: Collection;
  today: string;
  search: CollectionSearch;
  onSearch: (search: CollectionSearch) => void;
}) {
  const query = useCollectionItems(collection.name);
  const navigate = useNavigate();
  const targets = useLinkTargets();
  const [text, setText] = useState("");

  const [controlsOpen, setControlsOpen] = useState(
    Boolean(search.filter || search.conditions?.length),
  );

  const [scope, setScope] = useState("all");
  const items = query.data ?? [];
  const views = supportedViews(collection, items);

  const saved = views.filter((view) => view.label);

  const selected =
    saved.find((view) => view.label === search.saved) ??
    views.find(
      (view) =>
        !view.label &&
        view.type === search.view &&
        (view.type === "table" ||
          (view.type === "board" ? view.groupBy : view.field) === search.field),
    ) ??
    views.find((view) => !view.label && view.type === search.view) ??
    views.find((view) => view.type === search.view) ??
    views[0];

  const overview =
    search.view === "cards" ||
    (!search.view &&
      !selected?.label &&
      (isEventCollection(collection) || isPublication(collection)));

  const sort = search.sort ?? (selected?.type === "table" ? selected.sort : null) ?? "title";

  const followUp = followUpField(collection);

  const summaries = visibleFields(collection).filter((field) =>
    collection.summary.includes(field.name),
  );

  const scoped = items.filter((item) => {
    if (scope === "all") return true;

    if (scope === "incomplete")
      return summaries.some(
        (field) => !fieldText(item.fields[field.name]) || isPlaceholder(item.fields[field.name]),
      );

    if (!followUp) return false;
    const date = parseVaultDate(fieldText(item.fields[followUp.name]));

    const days = staleDays(followUp.staleAfterDays, item.fields);

    return (
      days !== null &&
      (date ? daysBetween(lastDay(date), today) > days : followUp.staleAfterDays === days)
    );
  });

  const conditions = conditionsOf(search);
  const preset = overview ? [] : (selected?.filter ?? []);

  const filtered = visibleItems(
    scoped,
    collection,
    { conditions: [...preset, ...conditions] },
    text,
    sort,
  );

  const types = ["cards", ...new Set(views.map((view) => view.type))] as const;
  const hasFilters = conditions.length > 0 || scope !== "all";

  return (
    <div data-collection-page className="page-content" data-collection-color={collection.color}>
      {/* The top bar's breadcrumb says the same on the desktop shell. */}
      <div className="desk:hidden">
        <SectionLabel>
          Collections <span aria-hidden="true">/</span> {collection.label}
        </SectionLabel>
      </div>
      <PageHeader
        title={collection.label}
        icon={<CollectionIdentity collection={collection} />}
        count={collection.count}
      >
        <NewItemDialog
          collection={collection}
          onCreated={(path) => void navigate({ to: "/items/$", params: { _splat: path } })}
        />
      </PageHeader>
      <div className="space-y-4" role="toolbar" aria-label="Collection controls">
        <div className="section-toolbar" data-ui="collection-primary-controls">
          <div data-collection-views className="segmented-control" aria-label="Views">
            {types.map((type) => (
              <Button
                type="button"
                variant="ghost"
                key={type}
                aria-pressed={type === "cards" ? overview : !overview && selected?.type === type}
                onClick={() =>
                  onSearch({
                    ...search,
                    view: type,
                    saved: undefined,
                    field: undefined,
                    sort: search.saved ? undefined : search.sort,
                  })
                }
              >
                {type === "cards" ? (
                  <LayoutGrid aria-hidden="true" />
                ) : type === "table" ? (
                  <Table2 aria-hidden="true" />
                ) : type === "board" ? (
                  <Columns3 aria-hidden="true" />
                ) : (
                  <CalendarDays aria-hidden="true" />
                )}
                {type === "cards" ? "Overview" : fieldLabel(type)}
              </Button>
            ))}
          </div>
          {saved.length > 0 && (
            <SelectField
              label="Saved view"
              value={overview ? "" : (selected?.label ?? "")}
              options={[
                { value: "", label: "Saved views" },
                ...saved.flatMap((view) =>
                  view.label ? [{ label: view.label, value: view.label }] : [],
                ),
              ]}
              onChange={(label) => {
                const view = saved.find((candidate) => candidate.label === label);
                setScope("all");
                setText("");
                onSearch({ view: view?.type ?? "cards", saved: view?.label });
              }}
            />
          )}
          <div className="collection-query" data-collection-search>
            <Search aria-hidden="true" className="size-4 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search collection"
              placeholder={`Search ${collection.label.toLocaleLowerCase()}…`}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            data-collection-filter-toggle
            aria-expanded={controlsOpen}
            aria-controls="collection-filters"
            onClick={() => setControlsOpen(!controlsOpen)}
          >
            <SlidersHorizontal aria-hidden="true" />
            Filters
            {hasFilters && <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />}
          </Button>
        </div>
        {controlsOpen && (
          <div
            id="collection-filters"
            data-ui="collection-secondary-controls"
            className="filter-grid"
          >
            {(followUp || summaries.length > 0) && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Show</p>
                <SelectField
                  label="Show"
                  value={scope}
                  options={[
                    { value: "all", label: `All ${collection.label.toLocaleLowerCase()}` },
                    ...(followUp
                      ? [{ value: "follow-up", label: `${fieldLabel(followUp.name)} is overdue` }]
                      : []),
                    ...(summaries.length
                      ? [{ value: "incomplete", label: "Missing details" }]
                      : []),
                  ]}
                  onChange={setScope}
                />
              </div>
            )}
            <>
              {selected && selected.type !== "table" && !overview && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {selected.type === "board" ? "Group by" : "Date field"}
                  </p>
                  <SelectField
                    label={selected.type === "board" ? "Group by" : "Date field"}
                    value={selected.type === "board" ? selected.groupBy : selected.field}
                    options={views.flatMap((view) =>
                      view.type === selected.type && !view.label
                        ? [
                            {
                              value: view.type === "board" ? view.groupBy : view.field,
                              label: fieldLabel(view.type === "board" ? view.groupBy : view.field),
                            },
                          ]
                        : [],
                    )}
                    onChange={(value) => onSearch({ ...search, saved: undefined, field: value })}
                  />
                </div>
              )}
              <Conditions
                collection={collection}
                items={items}
                conditions={conditions}
                onChange={(next) => {
                  const first = next[0];

                  const simple =
                    next.length === 1 && first?.op === "is" && first.values.length <= 1;

                  onSearch({
                    ...search,
                    filter: simple ? first.field : undefined,
                    value: simple ? first.values[0] : undefined,
                    conditions: simple || !next.length ? undefined : next,
                  });
                }}
              />
            </>
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Sort</p>
              <SelectField
                label="Sort"
                value={sort}
                options={[
                  ...new Set([
                    "title",
                    ...visibleFields(collection)
                      .filter(
                        (field) =>
                          field.type === "date" || field.type === "number" || field.type === "enum",
                      )
                      .map((field) => field.name),
                  ]),
                ].flatMap((name) => [
                  { value: name, label: `${fieldLabel(name)}, ascending` },
                  { value: `-${name}`, label: `${fieldLabel(name)}, descending` },
                ])}
                onChange={(value) => onSearch({ ...search, sort: value })}
              />
            </div>
            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setScope("all");
                  onSearch({
                    ...search,
                    conditions: undefined,
                    filter: undefined,
                    value: undefined,
                  });
                }}
              >
                Clear filter
              </Button>
            )}
          </div>
        )}
      </div>
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && !filtered.length && (
        <EmptyState
          icon={Search}
          title={items.length ? "No matching items." : "No items in this collection."}
        />
      )}
      {query.data &&
        filtered.length > 0 &&
        (overview ? (
          <CollectionOverview
            collection={collection}
            items={filtered}
            today={today}
            targets={targets.data}
          />
        ) : selected?.type === "board" ? (
          <CollectionBoard
            collection={collection}
            items={filtered}
            field={selected.groupBy}
            today={today}
            targets={targets.data}
          />
        ) : selected?.type === "calendar" ? (
          <CollectionCalendar
            collection={collection}
            items={filtered}
            field={selected.field}
            today={today}
          />
        ) : (
          <CollectionTable
            collection={collection}
            items={filtered}
            today={today}
            sort={sort}
            onSort={(next) => onSearch({ ...search, sort: next })}
            targets={targets.data}
          />
        ))}
    </div>
  );
}
