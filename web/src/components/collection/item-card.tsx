import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { EditItemDialog } from "../edit/edit-item-dialog.tsx";
import { FieldValueView } from "../fields/field-value-view.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";
import { fieldLabel, isPeople, isPlaceholder, overviewFields } from "./presentation.ts";

export function ItemTitle({ item }: { item: ItemSummary }) {
  return (
    <Link
      data-item-title
      className="flex min-h-11 min-w-0 items-center gap-2 break-words font-medium text-foreground hover:text-primary"
      to="/items/$"
      params={{ _splat: item.path }}
    >
      <span className="min-w-0 break-words">{item.title}</span>
    </Link>
  );
}

export function ItemCard({
  item,
  collection,
  today,
  targets,
  handle,
}: {
  item: ItemSummary;
  collection: Collection;
  today: string;
  targets?: GraphNode[];
  handle?: ReactNode;
}) {
  const people = isPeople(collection);
  const fields = overviewFields(collection);

  return (
    <article
      data-item-card
      data-person-card={people}
      className="min-w-0 rounded-lg border bg-card p-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        {handle}
        {collection.doneField && (
          <TaskCheckbox
            item={item}
            field={collection.doneField}
            checked={item.fields[collection.doneField] === true}
            label={`Done: ${item.title}`}
          />
        )}
        {people && (
          <span className="person-avatar" aria-hidden="true">
            {item.title.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <ItemTitle item={item} />
        </div>
        <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </div>
      <dl className="mt-4 space-y-3 border-t pt-4 text-sm text-subtle-foreground">
        {fields.map((field) => (
          <div className="min-w-0" key={field.name}>
            <dt className="text-xs text-muted-foreground">{fieldLabel(field.name)}</dt>
            <dd className="min-w-0 break-words">
              {isPlaceholder(item.fields[field.name]) ||
              item.fields[field.name] == null ||
              item.fields[field.name] === "" ? (
                <span className="text-muted-foreground">Not added</span>
              ) : (
                <FieldValueView
                  field={field}
                  value={item.fields[field.name]}
                  today={today}
                  targets={targets}
                />
              )}
            </dd>
          </div>
        ))}
      </dl>
      {people && (
        <footer className="mt-auto flex items-center justify-between gap-3 border-t pt-4">
          <span className="text-xs text-muted-foreground">
            {item.linkCount} {item.linkCount === 1 ? "connection" : "connections"}
          </span>
          <EditItemDialog item={item} collection={collection} />
        </footer>
      )}
    </article>
  );
}
