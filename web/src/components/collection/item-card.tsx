import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { PropertyField } from "../edit/property-field.tsx";
import {
  fieldLabel,
  isPeople,
  isPlaceholder,
  overviewFields,
  visibleFields,
} from "./presentation.ts";
import type { ReactNode } from "react";

import { FieldValueView } from "../fields/field-value-view.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";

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
  const doneField = collection.doneField;
  const [editing, setEditing] = useState(false);
  const people = isPeople(collection);

  return (
    <article data-item-card className="min-w-0 rounded-lg border bg-card p-5">
      <div className="flex min-w-0 items-start gap-2">
        {handle}
        {doneField && (
          <TaskCheckbox
            item={item}
            field={doneField}
            checked={item.fields[doneField] === true}
            label={`Done: ${item.title}`}
          />
        )}
        <ItemTitle item={item} />
        <ArrowUpRight
          aria-hidden="true"
          className="mt-3 ml-auto size-4 shrink-0 text-muted-foreground"
        />
      </div>
      <dl className="mt-2 space-y-2 border-t pt-2 text-sm text-subtle-foreground">
        {overviewFields(collection).map((field) => {
          const name = field.name;

          if (
            item.fields[name] == null ||
            item.fields[name] === "" ||
            isPlaceholder(item.fields[name])
          )
            return null;

          return field && name !== doneField ? (
            <div className="flex min-w-0 flex-wrap gap-x-2" key={name}>
              <dt className="text-xs text-muted-foreground">{fieldLabel(name)}</dt>
              <dd className="min-w-0 break-words">
                <FieldValueView
                  field={field}
                  value={item.fields[name]}
                  today={today}
                  targets={targets}
                />
              </dd>
            </div>
          ) : null;
        })}
      </dl>
      {people && (
        <>
          <button
            type="button"
            className="app-disclosure mt-3"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Close quick edit" : "Quick edit"}
          </button>
          {editing && (
            <dl className="mt-3 space-y-3 border-t pt-3">
              {visibleFields(collection).map((field) => (
                <div key={field.name}>
                  <dt className="mb-1 text-xs text-muted-foreground">{fieldLabel(field.name)}</dt>
                  <dd>
                    <PropertyField
                      item={item}
                      name={field.name}
                      def={field}
                      value={item.fields[field.name]}
                      today={today}
                      resolve={(target) => {
                        const node = targets?.find(
                          (entry) => entry.slug === target || entry.id === target,
                        );

                        return node ? { path: node.id, title: node.title } : null;
                      }}
                    />
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </article>
  );
}
