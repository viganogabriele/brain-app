import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import type { Collection, GraphNode, ItemSummary, WritableValue } from "@brain/shared";
import { GripVertical, Lock } from "lucide-react";
import { useState } from "react";

import {
  boardSteps,
  detectCollision,
  keyboardCodes,
  useFieldMove,
  zoneKeyboardGetter,
} from "../edit/dnd.ts";
import { fieldText } from "../fields/field-value-view.tsx";
import { ItemCard } from "./item-card.tsx";

interface Column {
  id: string;
  label: string;
  values: string[];
  /** What dropping on the column writes; undefined for the catch-all column. */
  drop: WritableValue | undefined;
}

const instructions =
  "Press space to pick up a card, the left and right arrow keys to choose a column, space to drop it and escape to cancel.";

function BoardColumn({
  column,
  count,
  children,
}: {
  column: Column;
  count: number;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: column.id,
    disabled: column.drop === undefined,
  });

  return (
    <section
      ref={setNodeRef}
      aria-label={column.label}
      className={
        isOver
          ? "w-64 shrink-0 space-y-2 rounded-lg border border-border bg-muted/60 p-2 ring-2 ring-ring"
          : "w-64 shrink-0 space-y-2 rounded-lg border border-border bg-muted/40 p-2"
      }
    >
      <h2 className="flex items-center justify-between gap-3 border-b border-border/70 px-2 pb-2 font-semibold">
        <span className="flex min-w-0 items-center gap-2 truncate">
          <span className="size-1.5 shrink-0 rounded-full bg-primary/70" aria-hidden="true" />
          {column.label}
        </span>
        <span className="rounded-full bg-background px-2 py-0.5 font-mono text-xs text-muted-foreground">
          {count}
        </span>
      </h2>
      {children}
    </section>
  );
}

function BoardCard({
  item,
  collection,
  today,
  targets,
  origin,
  pending,
}: {
  item: ItemSummary;
  collection: Collection;
  today: string;
  targets?: GraphNode[];
  origin: string;
  pending: boolean;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: item.path,
    disabled: item.readonly,
    data: { origin },
  });

  return (
    <div
      ref={setNodeRef}
      aria-busy={pending}
      className={isDragging ? "opacity-40" : pending ? "opacity-70" : undefined}
    >
      <ItemCard
        item={item}
        collection={collection}
        today={today}
        targets={targets}
        handle={
          item.readonly ? (
            <span className="inline-flex min-h-11 min-w-11 items-center justify-center">
              <Lock className="size-4 text-muted-foreground" aria-label="Read-only" />
            </span>
          ) : (
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              aria-label={`Move ${item.title}`}
              className="inline-flex min-h-11 min-w-11 shrink-0 cursor-grab items-center justify-center rounded-md hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:min-h-0 md:min-w-0 md:w-8"
            >
              <GripVertical aria-hidden="true" className="size-4 text-muted-foreground" />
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

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes,
      coordinateGetter: zoneKeyboardGetter(boardSteps),
    }),
  );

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

  function columnOf(item: ItemSummary) {
    return columns.find((column) => column.values.includes(fieldText(item.fields[field])));
  }

  function itemFor(id: string | number) {
    return items.find((item) => item.path === id);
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

    if (!item || !target || target.drop === undefined || columnOf(item) === target) return;

    move(item, field, columnOf(item)?.label ?? "(empty)", target.label, target.drop);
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
      <div data-collection-board className="flex gap-5 overflow-x-auto pb-4">
        {columns.map((column) => {
          const cards = items.filter((item) => columnOf(item) === column);

          return (
            <BoardColumn key={column.id} column={column} count={cards.length}>
              {cards.map((item) => (
                <BoardCard
                  key={item.path}
                  item={item}
                  collection={collection}
                  today={today}
                  targets={targets}
                  origin={column.id}
                  pending={isPending(item.path)}
                />
              ))}
            </BoardColumn>
          );
        })}
      </div>
      <DragOverlay>
        {dragging && (
          <div className="rounded-lg border bg-card p-3 font-semibold shadow-lg">
            {dragging.title}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
