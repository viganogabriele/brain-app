import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { LockKeyhole } from "lucide-react";
import type { ReactNode } from "react";

import { FieldValueView } from "../fields/field-value-view.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";

export function ItemTitle({ item }: { item: ItemSummary }) {
  return (
    <Link
      className="inline-flex min-h-11 items-center gap-2 break-words font-medium md:min-h-8 text-foreground hover:underline"
      to="/items/$"
      params={{ _splat: item.path }}
    >
      {item.title}
      {item.private && <LockKeyhole className="size-4" aria-label="Private item" />}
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

  return (
    <article className="min-w-0 rounded-lg border bg-card p-3">
      <div className="flex min-w-0 items-start gap-1">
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
      </div>
      <dl className="mt-2 space-y-2 border-t pt-2 text-sm text-subtle-foreground">
        {collection.summary.map((name) => {
          const field = collection.fields.find((candidate) => candidate.name === name);

          return field && name !== doneField ? (
            <div className="flex min-w-0 flex-wrap gap-x-2" key={name}>
              <dt className="break-all font-mono text-muted-foreground">{name}</dt>
              <dd className="min-w-0 break-all">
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
    </article>
  );
}
