import {
  DndContext,
  DragOverlay,
  useDraggable,
  useDroppable,
  type Announcements,
  type DragEndEvent,
  type DropAnimation,
} from "@dnd-kit/core";
import type { Collection, GraphNode, ItemSummary, WritableValue } from "@brain/shared";
import { Check, ChevronDown, GripVertical, Lock } from "lucide-react";
import { useState } from "react";

import { boardSteps, detectCollision, useFieldMove, useDragSensors } from "../edit/dnd.ts";
import { fieldText } from "../fields/field-value-view.tsx";
import { Badge } from "../ui/badge.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { ItemCard } from "./item-card.tsx";

interface Column {
  id: string;
  label: string;
  values: string[];
  /** What dropping on the column writes; undefined for the catch-all column. */
  drop: WritableValue | undefined;
}

const instructions =
  "Press space to pick up a card, the left and right arrow keys to choose a column, space to drop it and escape to cancel. Or use the card's column menu.";

const dropAnimation: DropAnimation = {
  duration: 220,
  easing: "cubic-bezier(0.22, 1, 0.36, 1)",
};

function BoardColumn({
  column,
  count,
  focused,
  children,
}: {
  column: Column;
  count: number;
  focused: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver, active } = useDroppable({
    id: column.id,
    disabled: column.drop === undefined,
  });

  const [manual, setCollapsed] = useState<boolean | null>(null);
  const collapsed = manual ?? (!focused && column.drop === "never-met" && count > 10);
  const origin = active?.data.current?.["origin"];

  return (
    <section
      ref={setNodeRef}
      aria-label={column.label}
      data-board-lane
      data-collapsed={collapsed}
      data-over={isOver && origin !== column.id}
      data-dragging={active ? (column.drop === undefined ? "closed" : "open") : undefined}
      className="min-w-60 flex-1 space-y-3 rounded-3xl p-3"
    >
      <h2 className="flex items-center justify-between gap-3 px-1 pb-3 font-medium">
        <span className="flex min-w-0 items-center gap-2 truncate">
          <span data-board-lane-dot className="size-2 shrink-0 rounded-full" aria-hidden="true" />
          {column.label}
        </span>
        <button
          type="button"
          className="relative inline-flex min-h-11 items-center gap-1"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          <span className="sr-only">
            {collapsed ? "Expand" : "Collapse"} {column.label}
          </span>{" "}
          <Badge variant="outline">{count}</Badge>
          <ChevronDown className={collapsed ? "size-4 -rotate-90" : "size-4"} aria-hidden="true" />
        </button>
      </h2>
      {!collapsed && (
        <div className="space-y-3 overflow-y-auto" data-lane-cards>
          {children}
        </div>
      )}
      {!collapsed && count === 0 && (
        <p data-board-lane-empty>
          {column.drop === undefined ? "Nothing here" : "Drop a card here"}
        </p>
      )}
    </section>
  );
}

function MoveMenu({
  item,
  current,
  columns,
  onMove,
}: {
  item: ItemSummary;
  current: Column | undefined;
  columns: Column[];
  onMove: (target: Column) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-board-move
          aria-label={`Move ${item.title}: now in ${current?.label ?? "no column"}`}
        >
          <span data-board-lane-dot className="size-1.5 shrink-0 rounded-full" aria-hidden="true" />
          <span className="min-w-0 truncate">{current?.label ?? "(empty)"}</span>
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        {columns
          .filter((column) => column.drop !== undefined)
          .map((column) => (
            <DropdownMenuItem
              key={column.id}
              disabled={column === current}
              onSelect={() => onMove(column)}
            >
              {column === current ? <Check /> : <span className="size-4" aria-hidden="true" />}
              {column.label}
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BoardCard({
  item,
  collection,
  field,
  today,
  targets,
  origin,
  pending,
  menu,
}: {
  item: ItemSummary;
  collection: Collection;
  field: string;
  today: string;
  targets?: GraphNode[];
  origin: string;
  pending: boolean;
  menu: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: item.path,
    disabled: item.readonly || pending,
    data: { origin },
  });

  // The whole card picks up with a pointer (after a short move, or a long press on touch screens) so
  // its links and buttons keep working; the grip is the keyboard handle.
  const { onKeyDown, ...pointer } = listeners ?? {};

  return (
    <div
      ref={setNodeRef}
      {...(item.readonly ? {} : pointer)}
      aria-busy={pending}
      data-board-card
      data-dragging={isDragging || undefined}
      data-pending={pending || undefined}
    >
      <ItemCard
        item={item}
        collection={collection}
        today={today}
        targets={targets}
        omitField={field}
        footerAction={item.readonly ? undefined : menu}
        handle={
          item.readonly ? (
            <span className="inline-flex min-h-11 min-w-11 items-center justify-center md:min-h-8 md:min-w-8">
              <Lock className="size-4 text-muted-foreground" aria-label="Read-only" />
            </span>
          ) : (
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              onKeyDown={(event) => onKeyDown?.(event)}
              aria-label={`Move ${item.title}`}
              data-board-grip
            >
              <GripVertical aria-hidden="true" className="size-4" />
            </button>
          )
        }
      />
    </div>
  );
}

export function CollectionBoard({
  collection,
  items,
  field,
  today,
  targets,
}: {
  collection: Collection;
  items: ItemSummary[];
  field: string;
  today: string;
  targets?: GraphNode[];
}) {
  const definition = collection.fields.find((candidate) => candidate.name === field);
  const { move, isPending } = useFieldMove();
  const [dragging, setDragging] = useState<ItemSummary | null>(null);

  // Cards dropped on another lane wait there until the index shows the new value (or the write fails).
  const [placed, setPlaced] = useState<ReadonlyMap<string, { column: string; hash: string }>>(
    new Map(),
  );

  const sensors = useDragSensors(boardSteps);

  const present = [
    ...new Set(
      items.flatMap((item) => {
        const value = fieldText(item.fields[field]);

        return value ? [value] : [];
      }),
    ),
  ].toSorted();

  const declared = definition?.values;

  const columns: Column[] = (declared ?? present).map((value) => ({
    id: `column:${value}`,
    label: value,
    values: [value],
    drop: value,
  }));

  const outside = declared ? present.filter((value) => !declared.includes(value)) : [];

  if (outside.length)
    columns.push({ id: "column-other", label: "Other", values: outside, drop: undefined });

  if (items.some((item) => !fieldText(item.fields[field])))
    columns.push({ id: "column-empty", label: "(empty)", values: [""], drop: null });

  function storedColumnOf(item: ItemSummary) {
    return columns.find((column) => column.values.includes(fieldText(item.fields[field])));
  }

  function columnOf(item: ItemSummary) {
    const waiting = placed.get(item.path);

    // A newer version of the file means the index has caught up: show what it says.
    if (waiting && waiting.hash === item.hash)
      return columns.find((column) => column.id === waiting.column) ?? storedColumnOf(item);

    return storedColumnOf(item);
  }

  function itemFor(id: string | number) {
    return items.find((item) => item.path === id);
  }

  function moveTo(item: ItemSummary, target: Column) {
    const from = columnOf(item);

    if (item.readonly || isPending(item.path) || target.drop === undefined || from === target)
      return;

    setPlaced((current) => new Map(current).set(item.path, { column: target.id, hash: item.hash }));

    void move(item, field, from?.label ?? "(empty)", target.label, target.drop).then((saved) => {
      if (saved) return;

      setPlaced((current) => {
        const next = new Map(current);
        next.delete(item.path);

        return next;
      });
    });
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${itemFor(active.id)?.title ?? "card"}`,
    onDragOver: ({ active, over }) =>
      over
        ? `${itemFor(active.id)?.title ?? "Card"} is over ${columns.find((column) => column.id === over.id)?.label ?? "a column"}`
        : undefined,
    onDragEnd: ({ active, over }) =>
      `${itemFor(active.id)?.title ?? "Card"} ${over ? "dropped, saving" : "was not moved"}`,
    onDragCancel: ({ active }) => `Moving ${itemFor(active.id)?.title ?? "card"} cancelled`,
  };

  function dragEnd({ active, over }: DragEndEvent) {
    setDragging(null);

    const item = itemFor(active.id);
    const target = columns.find((column) => column.id === over?.id);

    if (item && target) moveTo(item, target);
  }

  return (
    <DndContext
      id={`board-${collection.name}`}
      sensors={sensors}
      collisionDetection={detectCollision}
      accessibility={{ announcements, screenReaderInstructions: { draggable: instructions } }}
      onDragStart={({ active }) => setDragging(itemFor(active.id) ?? null)}
      onDragEnd={dragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <div data-collection-board className="flex gap-3 overflow-x-auto pb-4">
        {columns.map((column) => {
          const cards = items.filter((item) => columnOf(item) === column);

          return (
            <BoardColumn
              focused={cards.length === items.length}
              key={column.id}
              column={column}
              count={cards.length}
            >
              {cards.map((item) => (
                <BoardCard
                  key={item.path}
                  item={item}
                  collection={collection}
                  field={field}
                  today={today}
                  targets={targets}
                  origin={column.id}
                  pending={isPending(item.path)}
                  menu={
                    <MoveMenu
                      item={item}
                      current={column}
                      columns={columns}
                      onMove={(target) => moveTo(item, target)}
                    />
                  }
                />
              ))}
            </BoardColumn>
          );
        })}
      </div>
      <DragOverlay dropAnimation={dropAnimation}>
        {dragging && (
          <div data-board-overlay>
            <ItemCard
              item={dragging}
              collection={collection}
              today={today}
              targets={targets}
              omitField={field}
              handle={
                <span data-board-grip aria-hidden="true">
                  <GripVertical className="size-4" />
                </span>
              }
            />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
