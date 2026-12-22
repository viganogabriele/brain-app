import "./collection.css";
import type { Collection, Filter } from "@brain/shared";
import {
  CalendarDays,
  Columns3,
  GanttChart,
  LayoutGrid,
  Lock,
  Search,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { formatCount } from "../../lib/format.ts";
import { usePrivateMode } from "../../lib/private-mode.tsx";
import { useCollectionItems, useLinkTargets } from "../../lib/queries.ts";
import { useSpaceOf } from "../../lib/spaces.ts";
import { NewItemDialog } from "../edit/new-item-dialog.tsx";
import { HiddenItems } from "../shell/private-switch.tsx";
import { SpaceTabs } from "../shell/space-tabs.tsx";
import { Button } from "../ui/button.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { Input } from "../ui/input.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import { SelectField } from "../ui/select-field.tsx";
import { CollectionCalendar } from "./calendar.tsx";
import { CollectionBoard } from "./collection-board.tsx";
import { CollectionIdentity } from "./collection-identity.tsx";
import { CollectionOverview } from "./collection-overview.tsx";
import { CollectionTable } from "./collection-table.tsx";
import { FacetBar } from "./facet-bar.tsx";
import {
  conditionsOf,
  defaultLayout,
  filterItems,
  inScope,
  sortItems,
  sortOptions,
  supportedViews,
  type CollectionSearch,
  type Layout,
} from "./model.ts";
import { fieldLabel, followUpField, timelineField } from "./presentation.ts";
import { ReadState } from "./read-state.tsx";

const LAYOUTS: Record<Layout, { label: string; icon: LucideIcon }> = {
  cards: { label: "Cards", icon: LayoutGrid },
  table: { label: "Table", icon: Table2 },
  board: { label: "Board", icon: Columns3 },
  calendar: { label: "Calendar", icon: CalendarDays },
};

const TIMELINE = { label: "Timeline", icon: GanttChart };

/** The search parameters that say which items are shown, without the layout. */
const EVERYTHING = {
  saved: undefined,
  scope: undefined,
  filter: undefined,
  value: undefined,
  conditions: undefined,
};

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
  const space = useSpaceOf(collection.name);
  const { setPrivate, isPrivate } = usePrivateMode();
  const [text, setText] = useState("");
  const items = query.data ?? [];
  const views = supportedViews(collection, items);
  const savedViews = views.filter((view) => view.label);
  const plainViews = views.filter((view) => !view.label);

  // A saved view chooses the items and suggests a layout; the layout can then be changed freely.
  const saved = savedViews.find((view) => view.label === search.saved);
  const layout = search.view ?? saved?.type ?? defaultLayout(collection);
  const sameLayout = plainViews.filter((view) => view.type === layout);

  const fieldOf = (view: (typeof views)[number]) =>
    view.type === "board" ? view.groupBy : view.type === "calendar" ? view.field : "";

  const view =
    sameLayout.find((entry) => fieldOf(entry) === search.field) ??
    (saved?.type === layout ? saved : undefined) ??
    sameLayout[0];

  const timeline = timelineField(collection);

  const sort =
    search.sort ??
    (saved?.type === "table" ? saved.sort : null) ??
    (view?.type === "table" ? view.sort : null) ??
    (layout === "cards" && timeline ? `-${timeline.name}` : "title");

  const conditions = conditionsOf(search);
  const preset = saved?.filter ?? [];
  const { scope } = search;

  const matching = (chosen: Filter[]) =>
    filterItems(
      scope ? items.filter((item) => inScope(item, collection, scope, today)) : items,
      [...preset, ...chosen],
      text,
    );

  const filtered = sortItems(matching(conditions), collection, sort);
  const layouts = ["cards", ...new Set(views.map((entry) => entry.type))] as const;
  const followUp = followUpField(collection);
  const overdue = items.filter((item) => inScope(item, collection, "overdue", today)).length;
  const incomplete = items.filter((item) => inScope(item, collection, "incomplete", today)).length;

  const choices = [
    { key: "all", label: "All", count: items.length, active: !saved && !scope, next: {} },
    ...savedViews.map((entry) => ({
      key: `saved:${entry.label}`,
      label: entry.label ?? "",
      count: filterItems(items, entry.filter ?? [], "").length,
      active: entry === saved,
      next: { view: undefined, field: undefined, sort: undefined, saved: entry.label },
    })),
    ...(followUp && (overdue > 0 || scope === "overdue")
      ? [
          {
            key: "overdue",
            label: `${fieldLabel(followUp.name)} overdue`,
            count: overdue,
            active: scope === "overdue",
            next: { scope: "overdue" as const },
          },
        ]
      : []),
    // When every item lacks something the choice would be the same as "All".
    ...((incomplete > 0 && incomplete < items.length) || scope === "incomplete"
      ? [
          {
            key: "incomplete",
            label: "Missing details",
            count: incomplete,
            active: scope === "incomplete",
            next: { scope: "incomplete" as const },
          },
        ]
      : []),
  ];

  function setConditions(next: Filter[]) {
    const first = next[0];
    const simple = next.length === 1 && first?.op === "is" && first.values.length === 1;

    onSearch({
      ...search,
      filter: simple ? first.field : undefined,
      value: simple ? first.values[0] : undefined,
      conditions: simple || !next.length ? undefined : next,
    });
  }

  function clear() {
    setText("");
    onSearch({ ...search, ...EVERYTHING });
  }

  const hidden = isPrivate ? 0 : (collection.hiddenCount ?? 0);
  const noun = collection.label.toLocaleLowerCase();

  return (
    <div data-collection-page className="page-content" data-collection-color={collection.color}>
      <PageHeader
        title={collection.label}
        icon={<CollectionIdentity collection={collection} />}
        count={collection.count}
        tabs={space && <SpaceTabs space={space} current={collection.name} />}
      >
        <NewItemDialog
          collection={collection}
          onCreated={(path) => void navigate({ to: "/items/$", params: { _splat: path } })}
        />
      </PageHeader>
      <div
        data-collection-controls
        role="toolbar"
        aria-label="Collection controls"
        hidden={query.data?.length === 0}
      >
        <div data-collection-choices>
          {choices.length > 1 && (
            <div data-saved-views role="group" aria-label={`Which ${noun}`}>
              {choices.map((choice) => (
                <button
                  type="button"
                  key={choice.key}
                  aria-pressed={choice.active}
                  onClick={() => onSearch({ ...search, ...EVERYTHING, ...choice.next })}
                >
                  {choice.label}
                  <span data-choice-count>{formatCount(choice.count)}</span>
                </button>
              ))}
            </div>
          )}
          <div data-collection-views className="segmented-control" role="group" aria-label="Views">
            {layouts.map((type) => {
              const { label, icon: Icon } = type === "cards" && timeline ? TIMELINE : LAYOUTS[type];

              return (
                <Button
                  type="button"
                  variant="ghost"
                  key={type}
                  aria-pressed={layout === type}
                  onClick={() => onSearch({ ...search, view: type, field: undefined })}
                >
                  <Icon aria-hidden="true" />
                  {label}
                </Button>
              );
            })}
          </div>
        </div>
        <div data-collection-filters>
          <div data-collection-search>
            <Search aria-hidden="true" className="size-4 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search collection"
              placeholder={`Search ${noun}…`}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <div data-collection-refine>
            <FacetBar
              collection={collection}
              items={items}
              targets={targets.data}
              conditions={conditions}
              matching={matching}
              onChange={setConditions}
            />
            <div data-collection-order>
              {view && view.type !== "table" && layout !== "cards" && sameLayout.length > 1 && (
                <SelectField
                  label={view.type === "board" ? "Group by" : "Date field"}
                  value={fieldOf(view)}
                  options={sameLayout.map((entry) => ({
                    value: fieldOf(entry),
                    label: `By ${fieldLabel(fieldOf(entry)).toLocaleLowerCase()}`,
                  }))}
                  onChange={(value) => onSearch({ ...search, view: layout, field: value })}
                />
              )}
              {layout !== "calendar" && (
                <SelectField
                  label="Sort"
                  value={sort}
                  options={sortOptions(collection, sort)}
                  onChange={(value) => onSearch({ ...search, sort: value })}
                />
              )}
            </div>
          </div>
        </div>
      </div>
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && !items.length && (
        <EmptyState
          icon={hidden ? Lock : Search}
          title={hidden ? `All your ${noun} are private.` : "No items in this collection."}
          description={
            hidden
              ? `${formatCount(hidden)} are in the vault. Private files stay hidden until you ask for them.`
              : "Add the first one with New item, or create the file in the vault."
          }
          action={
            hidden ? (
              <Button variant="outline" onClick={() => setPrivate(true)}>
                Show private files
              </Button>
            ) : undefined
          }
        />
      )}
      {items.length > 0 && !filtered.length && (
        <EmptyState
          icon={Search}
          title="No matching items."
          action={
            <Button variant="outline" onClick={clear}>
              Clear search and filters
            </Button>
          }
        />
      )}
      {filtered.length > 0 &&
        (layout === "cards" ? (
          <CollectionOverview
            collection={collection}
            items={filtered}
            today={today}
            sort={sort}
            targets={targets.data}
          />
        ) : view?.type === "board" ? (
          <CollectionBoard
            collection={collection}
            items={filtered}
            field={view.groupBy}
            today={today}
            targets={targets.data}
          />
        ) : view?.type === "calendar" ? (
          <CollectionCalendar
            collection={collection}
            items={filtered}
            field={view.field}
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
      {items.length > 0 && <HiddenItems count={hidden} />}
    </div>
  );
}
