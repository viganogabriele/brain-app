import type { Collection } from "@brain/shared";
import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic";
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
  const graph = useGraph();
  const [text, setText] = useState("");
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

  const controls = (
    <>
      {selected && selected.type !== "table" && (
        <label className="text-sm">
          {selected.type === "board" ? "Group by" : "Date field"}
          <select
            className="min-h-11 rounded-md border bg-muted px-2"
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
      <input
        type="text"
        className="min-h-11 w-full rounded-md border border-input bg-muted px-3 text-sm disabled:opacity-50"
        aria-label="Search collection"
        placeholder="Search collection…"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <label className="text-sm">
        Filter
        <select
          aria-label="Filter field"
          className="min-h-11 rounded-md border bg-muted px-2"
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
          className="min-h-11 w-full rounded-md border border-input bg-muted px-3 text-sm disabled:opacity-50"
          aria-label="Filter value"
          placeholder="Value…"
          value={search.value ?? ""}
          onChange={(event) => onSearch({ ...search, value: event.target.value })}
        />
      )}
      <label className="text-sm">
        Sort
        <select
          aria-label="Sort"
          className="min-h-11 rounded-md border bg-muted px-2"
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
    <div className="space-y-4 p-4">
      <header className="flex items-center gap-2.5">
        <DynamicIcon
          aria-hidden="true"
          name={isIconName(collection.icon) ? collection.icon : "folder"}
          className={`size-6 ${collectionTextClass[collection.color]}`}
        />
        <h1 className="text-xl font-semibold">{collection.label}</h1>
        <span className="font-mono text-muted-foreground">{collection.count}</span>
      </header>
      <div
        className="flex items-center gap-2 md:flex-wrap md:gap-2.5"
        role="toolbar"
        aria-label="Collection controls"
      >
        <div className="flex min-w-0 rounded-md border md:gap-1 md:border-0" aria-label="Views">
          {types.map((type) => (
            <button
              type="button"
              className="min-h-11 min-w-11 rounded-md px-2 text-sm hover:bg-muted focus-visible:ring-2 aria-pressed:bg-muted disabled:opacity-50 md:border md:px-3"
              key={type}
              aria-pressed={selected?.type === type}
              onClick={() => onSearch({ ...search, view: type, field: undefined })}
            >
              {type.charAt(0).toUpperCase() + type.slice(1)}
            </button>
          ))}
        </div>
        <div className="hidden md:contents">{controls}</div>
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
              <div className="flex flex-col gap-4 p-4">{controls}</div>
            </div>
          </SheetContent>
        </Sheet>
        <span title="Coming with direct edits">
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 aria-pressed:bg-muted disabled:opacity-50"
            aria-label="New item"
            disabled
          >
            <span aria-hidden="true">+</span>
            <span className="hidden md:inline"> New</span>
          </button>
        </span>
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
