import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { GripVertical, LockKeyhole } from "lucide-react";

import { FieldValueView } from "../fields/field-value-view.tsx";

export function ItemTitle({ item }: { item: ItemSummary }) {
  return (
    <Link
      className="inline-flex min-h-11 items-center gap-2 font-semibold text-foreground hover:underline"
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
  grip = false,
}: {
  item: ItemSummary;
  collection: Collection;
  today: string;
  targets?: GraphNode[];
  grip?: boolean;
}) {
  return (
    <article className="rounded-lg border bg-card p-3">
      <div className="flex items-center gap-2">
        {grip && (
          <GripVertical
            className="size-4 text-muted-foreground"
            aria-label="Drag coming with direct edits"
          />
        )}
        <ItemTitle item={item} />
      </div>
      <dl className="space-y-1 text-sm text-subtle-foreground">
        {collection.summary.map((name) => {
          const field = collection.fields.find((candidate) => candidate.name === name);

          return field ? (
            <div className="flex flex-wrap gap-2" key={name}>
              <dt className="font-mono">{name}</dt>
              <dd>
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
