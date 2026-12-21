import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Network } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "../ui/avatar.tsx";
import { EditItemDialog } from "../edit/edit-item-dialog.tsx";
import { FieldValueView, fieldText, readableText } from "../fields/field-value-view.tsx";
import { relativeAge } from "../../lib/format.ts";
import { Badge } from "../ui/badge.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";
import { fieldLabel, isPlaceholder, overviewFields } from "./presentation.ts";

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

/** One item on one line of a phone's list: who or what it is, a few words about it, its state. */
export function ItemRow({
  item,
  collection,
  today,
  targets = [],
}: {
  item: ItemSummary;
  collection: Collection;
  today: string;
  targets?: GraphNode[];
}) {
  const fields = overviewFields(collection);
  const state = fields.find((field) => field.type === "enum");

  const about = fields.flatMap((field) => {
    const value = item.fields[field.name];

    if (field === state || value == null || value === "" || isPlaceholder(value)) return [];

    if (field.type === "date") return [relativeAge(fieldText(value), today)];

    return field.type === "boolean" ? [] : [readableText(fieldText(value), targets)];
  });

  return (
    <article data-item-row>
      {collection.doneField ? (
        <TaskCheckbox
          item={item}
          field={collection.doneField}
          checked={item.fields[collection.doneField] === true}
          label={`Done: ${item.title}`}
        />
      ) : (
        <Avatar
          name={item.title}
          tone={collection.color === "white" ? "neutral" : collection.color}
          aria-hidden="true"
        />
      )}
      <Link data-item-row-link to="/items/$" params={{ _splat: item.path }}>
        <span data-item-row-title>{item.title}</span>
        {about.length > 0 && <span data-item-row-about>{about.slice(0, 2).join(" · ")}</span>}
      </Link>
      {state && item.fields[state.name] != null && item.fields[state.name] !== "" && (
        <Badge variant="secondary">{fieldText(item.fields[state.name])}</Badge>
      )}
    </article>
  );
}

export function ItemCard({
  item,
  collection,
  today,
  targets,
  handle,
  omitField,
  footerAction,
}: {
  item: ItemSummary;
  collection: Collection;
  today: string;
  targets?: GraphNode[];
  handle?: ReactNode;
  omitField?: string;
  /** Shown in the footer before the edit button (the board's column menu). */
  footerAction?: ReactNode;
}) {
  const fields = overviewFields(collection, omitField);

  if (omitField) {
    for (const name of ["next_step", "next_date"]) {
      const def = collection.fields.find((field) => field.name === name);

      if (def && !fields.includes(def) && name !== omitField) fields.push(def);
    }
  }

  return (
    <article data-item-card className="surface-panel min-w-0 p-5">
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
        {!collection.doneField && (
          <Avatar
            name={item.title}
            tone={collection.color === "white" ? "neutral" : collection.color}
            aria-hidden="true"
          />
        )}
        <div className="min-w-0 flex-1">
          <ItemTitle item={item} />
        </div>
        {/* The title is the link for keyboards and screen readers; this is a larger pointer target. */}
        <Link
          to="/items/$"
          params={{ _splat: item.path }}
          tabIndex={-1}
          aria-hidden="true"
          data-collection-card-arrow
        >
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
      <dl className="mt-4 space-y-3 text-sm text-subtle-foreground">
        {fields.map((field) => (
          <div className="min-w-0" key={field.name}>
            <dt className="text-xs text-muted-foreground">{fieldLabel(field.name)}</dt>
            <dd className="min-w-0 break-words">
              {item.fields[field.name] == null || item.fields[field.name] === "" ? (
                <span className="text-muted-foreground">—</span>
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
      <footer data-item-card-footer>
        <span
          data-item-card-links
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs tabular-nums text-muted-foreground"
        >
          <Network aria-hidden="true" className="size-3.5" />
          {item.linkCount}
          <span data-item-card-links-word> {item.linkCount === 1 ? "link" : "links"}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          {footerAction}
          <EditItemDialog item={item} collection={collection} />
        </span>
      </footer>
    </article>
  );
}
