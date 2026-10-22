import "./collection.css";
import { daysBetween, lastDay, parseVaultDate, type Collection } from "@brain/shared";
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
  isEventCollection,
  isPeople,
  isPlaceholder,
  isPublication,
  visibleFields,
} from "./presentation.ts";
import { supportedViews, visibleItems, type CollectionSearch } from "./model.ts";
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
  const [controlsOpen, setControlsOpen] = useState(Boolean(search.filter));
  const [contactScope, setContactScope] = useState("all");
  const people = isPeople(collection);
  const items = query.data ?? [];
  const views = supportedViews(collection, items);

  const selected =
    views.find(
      (view) =>
        view.type === search.view &&
        (view.type === "table" ||
          (view.type === "board" ? view.groupBy : view.field) === search.field),
    ) ??
    views.find((view) => view.type === search.view) ??
    views[0];

  const overview =
    search.view === "cards" ||
    (!search.view && (people || isEventCollection(collection) || isPublication(collection)));

  const sort = search.sort ?? (selected?.type === "table" ? selected.sort : null) ?? "title";

  const followUp = collection.fields.find(
    (field) => field.type === "date" && field.staleAfterDays !== null,
  );

  const summaries = visibleFields(collection).filter((field) =>
    collection.summary.includes(field.name),
  );

  const scoped = items.filter((item) => {
    if (!people || contactScope === "all") return true;

    if (contactScope === "incomplete")
      return summaries.some(
        (field) => !fieldText(item.fields[field.name]) || isPlaceholder(item.fields[field.name]),
      );

    if (!followUp) return false;
    const date = parseVaultDate(fieldText(item.fields[followUp.name]));

    return !date || daysBetween(lastDay(date), today) > (followUp.staleAfterDays ?? 90);
  });

  const filtered = visibleItems(scoped, collection, search, text, sort);
  const types = ["cards", ...new Set(views.map((view) => view.type))] as const;

  const filterFields = visibleFields(collection).filter(
    (field) => ["enum", "link", "list"].includes(field.type) || field.name === search.filter,
  );

  const values = search.filter
    ? [
        ...new Set(
          items.map((item) => fieldText(item.fields[search.filter ?? ""])).filter(Boolean),
        ),
      ].toSorted()
    : [];

  return (
    <div data-collection-page className="page-content" data-collection-color={collection.color}>
      <SectionLabel>
        Collections <span aria-hidden="true">/</span> {collection.label}
      </SectionLabel>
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
                onClick={() => onSearch({ ...search, view: type, field: undefined })}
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
          <div className="collection-query" data-collection-search>
            <Search aria-hidden="true" className="size-4 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search collection"
              placeholder={people ? "Find a person…" : "Search this collection…"}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            data-collection-filter-toggle
            aria-label="Filter and sort"
            aria-expanded={controlsOpen}
            aria-controls="collection-filters"
            onClick={() => setControlsOpen(!controlsOpen)}
          >
            <SlidersHorizontal aria-hidden="true" />
            Filters
            {(search.filter || contactScope !== "all") && (
              <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
            )}
          </Button>
        </div>
        {controlsOpen && (
          <div
            id="collection-filters"
            data-ui="collection-secondary-controls"
            className="filter-grid"
          >
            {people ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Show</p>
                <SelectField
                  label="People filter"
                  value={contactScope}
                  options={[
                    { value: "all", label: "All contacts" },
                    ...(followUp ? [{ value: "follow-up", label: "Due for follow-up" }] : []),
                    { value: "incomplete", label: "Missing details" },
                  ]}
                  onChange={setContactScope}
                />
              </div>
            ) : (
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
                        view.type === selected.type
                          ? [
                              {
                                value: view.type === "board" ? view.groupBy : view.field,
                                label: fieldLabel(
                                  view.type === "board" ? view.groupBy : view.field,
                                ),
                              },
                            ]
                          : [],
                      )}
                      onChange={(value) => onSearch({ ...search, field: value })}
                    />
                  </div>
                )}
                {filterFields.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">Filter</p>
                    <SelectField
                      label="Filter field"
                      value={search.filter ?? ""}
                      options={[
                        { value: "", label: "All items" },
                        ...filterFields.map((field) => ({
                          value: field.name,
                          label: fieldLabel(field.name),
                        })),
                      ]}
                      onChange={(value) =>
                        onSearch({ ...search, filter: value || undefined, value: undefined })
                      }
                    />
                  </div>
                )}
                {search.filter && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">Value</p>
                    <SelectField
                      label="Filter value"
                      value={search.value ?? ""}
                      options={[
                        { value: "", label: "Any value" },
                        ...values.map((value) => ({ value, label: value })),
                      ]}
                      onChange={(value) => onSearch({ ...search, value: value || undefined })}
                    />
                  </div>
                )}
              </>
            )}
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
            {(search.filter || contactScope !== "all") && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setContactScope("all");
                  onSearch({ ...search, filter: undefined, value: undefined });
                }}
              >
                Clear filter
              </Button>
            )}
          </div>
        )}
      </div>
      {people && (
        <p className="text-xs text-muted-foreground">
          Open a profile to read its notes. Use Edit to update all details together.
        </p>
      )}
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
