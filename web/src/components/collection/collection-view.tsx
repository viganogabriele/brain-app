import "./collection.css";

import { Search, SlidersHorizontal } from "lucide-react";
import type { Collection } from "@brain/shared";
import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { collectionTextClass } from "../../lib/collections.ts";
import { useCollectionItems, useGraph } from "../../lib/queries.ts";
import {
  Sheet,
  SheetContent,
  SheetClose,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "../ui/sheet.tsx";
import { Button } from "../ui/button.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import { NewItemDialog } from "../edit/new-item-dialog.tsx";
import { CollectionCalendar } from "./calendar.tsx";
import { CollectionBoard } from "./collection-board.tsx";
import { CollectionTable } from "./collection-table.tsx";
import { supportedViews, visibleItems, type CollectionSearch } from "./model.ts";
import { ReadState } from "./read-state.tsx";

function isIconName(name: string): name is IconName {
  return iconNames.some((candidate) => candidate === name);
}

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
  const graph = useGraph();
  const [text, setText] = useState("");
  const [controlsOpen, setControlsOpen] = useState(Boolean(search.filter));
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
    collection.views[0];

  const sort = search.sort ?? (selected?.type === "table" ? selected.sort : null) ?? "title";
  const filtered = visibleItems(items, collection, search, text, sort);

  const types = [...new Set(views.map((view) => view.type))];

  const searchControl = (
    <input
      type="text"
      className="app-control w-full"
      aria-label="Search collection"
      placeholder="Search collection…"
      value={text}
      onChange={(event) => setText(event.target.value)}
    />
  );

  const secondaryControls = (
    <>
      {selected && selected.type !== "table" && (
        <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">
          {selected.type === "board" ? "Group by" : "Date field"}
          <select
            className="app-control"
            aria-label={selected.type === "board" ? "Group by" : "Date field"}
            value={selected.type === "board" ? selected.groupBy : selected.field}
            onChange={(event) => onSearch({ ...search, field: event.target.value })}
          >
            {views.flatMap((view) =>
              view.type === selected.type
                ? [
                    <option key={view.type === "board" ? view.groupBy : view.field}>
                      {view.type === "board" ? view.groupBy : view.field}
                    </option>,
                  ]
                : [],
            )}
          </select>
        </label>
      )}
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">
        Filter
        <select
          aria-label="Filter field"
          className="app-control"
          value={search.filter ?? ""}
          onChange={(event) =>
            onSearch({ ...search, filter: event.target.value || undefined, value: undefined })
          }
        >
          <option value="">All fields</option>
          {collection.fields.map((field) => (
            <option key={field.name}>{field.name}</option>
          ))}
        </select>
      </label>
      {search.filter && (
        <input
          type="text"
          className="app-control w-full self-end"
          aria-label="Filter value"
          placeholder="Value…"
          value={search.value ?? ""}
          onChange={(event) => onSearch({ ...search, value: event.target.value })}
        />
      )}
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">
        Sort
        <select
          aria-label="Sort"
          className="app-control"
          value={sort}
          onChange={(event) => onSearch({ ...search, sort: event.target.value })}
        >
          {[...new Set(["title", ...collection.fields.map((field) => field.name)])].flatMap(
            (name) => [
              <option key={name} value={name}>
                {name} ↑
              </option>,
              <option key={`-${name}`} value={`-${name}`}>
                {name} ↓
              </option>,
            ],
          )}
        </select>
      </label>
    </>
  );

  return (
    <div className="min-w-0 space-y-5 p-4 md:p-6">
      <PageHeader
        title={collection.label}
        count={collection.count}
        icon={
          <DynamicIcon
            aria-hidden="true"
            name={isIconName(collection.icon) ? collection.icon : "folder"}
            className={`size-5 ${collectionTextClass[collection.color]}`}
          />
        }
      />
      <div
        className="flex min-w-0 flex-col gap-2.5"
        role="toolbar"
        aria-label="Collection controls"
      >
        <div
          data-ui="collection-primary-controls"
          className="flex min-w-0 flex-wrap items-center gap-2.5"
        >
          <div
            className="flex shrink-0 rounded-md border bg-muted/50 p-0.5 md:gap-1"
            aria-label="Views"
          >
            {types.map((type) => (
              <button
                type="button"
                className="flex h-11 min-w-11 items-center justify-center rounded-md px-2 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 aria-pressed:bg-accent aria-pressed:text-foreground md:h-8 md:px-3"
                key={type}
                aria-pressed={selected?.type === type}
                onClick={() => onSearch({ ...search, view: type, field: undefined })}
              >
                {type.charAt(0).toUpperCase() + type.slice(1)}
              </button>
            ))}
          </div>
          <div className="relative hidden min-w-36 max-w-xs flex-1 md:block">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <div data-collection-search>{searchControl}</div>
          </div>
          <div className="hidden md:block">
            <Button
              variant="outline"
              aria-label="Filter and sort"
              aria-description={search.filter ? "Filter active" : undefined}
              aria-expanded={controlsOpen}
              aria-controls="collection-filters"
              onClick={() => setControlsOpen(!controlsOpen)}
            >
              <SlidersHorizontal /> Filter and sort
              {search.filter && (
                <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
              )}
            </Button>
          </div>
          <div className="md:ml-auto">
            <NewItemDialog
              collection={collection}
              onCreated={(path) => void navigate({ to: "/items/$", params: { _splat: path } })}
            />
          </div>
          <Sheet>
            <SheetTrigger asChild>
              <button
                type="button"
                className="min-h-11 shrink-0 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 md:hidden"
              >
                Filter
              </button>
            </SheetTrigger>
            <SheetContent side="bottom" showCloseButton={false}>
              <div className="max-h-dvh overflow-y-auto">
                <SheetHeader>
                  <SheetTitle>Collection controls</SheetTitle>
                  <SheetDescription>Search, filter and arrange this collection.</SheetDescription>
                  <SheetClose asChild>
                    <button
                      type="button"
                      className="min-h-11 min-w-11 self-end rounded-md border px-3 text-sm focus-visible:ring-2"
                    >
                      Close
                    </button>
                  </SheetClose>
                </SheetHeader>
                <div className="flex flex-col gap-4 p-4">
                  {searchControl}
                  {secondaryControls}
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
        {controlsOpen && (
          <div
            id="collection-filters"
            data-ui="collection-secondary-controls"
            className="hidden flex-wrap items-end gap-2.5 rounded-lg border bg-card p-3 md:flex"
          >
            {secondaryControls}
            {search.filter && (
              <Button
                variant="ghost"
                onClick={() => onSearch({ ...search, filter: undefined, value: undefined })}
              >
                Clear filter
              </Button>
            )}
          </div>
        )}
      </div>
      <ReadState
        pending={query.isPending}
        error={query.error}
        retry={() => {
          void query.refetch();
        }}
      />
      {query.data && filtered.length === 0 && (
        <p className="p-4 text-muted-foreground">
          {items.length ? "No matching items." : "No items in this collection."}
        </p>
      )}
      {query.data &&
        (selected?.type === "board" ? (
          <CollectionBoard
            collection={collection}
            items={filtered}
            field={selected.groupBy}
            today={today}
            targets={graph.data?.nodes}
          />
        ) : selected?.type === "calendar" ? (
          <CollectionCalendar
            collection={collection}
            items={filtered}
            field={selected.field}
            today={today}
          />
        ) : filtered.length > 0 ? (
          <CollectionTable
            collection={collection}
            items={filtered}
            today={today}
            sort={sort}
            onSort={(next) => onSearch({ ...search, sort: next })}
            targets={graph.data?.nodes}
          />
        ) : null)}
    </div>
  );
}
