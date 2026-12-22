import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { Network } from "lucide-react";
import type { ReactNode } from "react";

import { EditItemDialog } from "../edit/edit-item-dialog.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";
import { EnumValue } from "../fields/enum-value.tsx";
import { Avatar } from "../ui/avatar.tsx";
import { gistOf } from "./item-gist.ts";
import { goesByName } from "./presentation.ts";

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

/** What stands before an item's name: its checkbox, or initials where a name means something. */
function Lead({ item, collection }: { item: ItemSummary; collection: Collection }) {
  if (collection.doneField)
    return (
      <TaskCheckbox
        item={item}
        field={collection.doneField}
        checked={item.fields[collection.doneField] === true}
        label={`Done: ${item.title}`}
      />
    );

  return goesByName(collection) ? (
    <Avatar
      name={item.title}
      tone={collection.color === "white" ? "neutral" : collection.color}
      aria-hidden="true"
    />
  ) : null;
}

/** One item on one line of a phone's list: who or what it is, a few words about it, its state. */
export function ItemRow({
  item,
  collection,
  today,
  targets,
}: {
  item: ItemSummary;
  collection: Collection;
  today: string;
  targets?: GraphNode[];
}) {
  const gist = gistOf(item, collection, today, { targets });
  const about = [...gist.about, ...(gist.date ? [gist.date] : [])].slice(0, 2).join(" · ");
  const state = gist.states[0];

  return (
    <article data-item-row>
      <Lead item={item} collection={collection} />
      <Link data-item-row-link to="/items/$" params={{ _splat: item.path }}>
        <span data-item-row-title>{item.title}</span>
        {(about || item.excerpt) && <span data-item-row-about>{about || item.excerpt}</span>}
      </Link>
      {state && <EnumValue {...state} />}
    </article>
  );
}

export function ItemCard({
  item,
  collection,
  today,
  targets,
  omitField,
  actions,
}: {
  item: ItemSummary;
  collection: Collection;
  today: string;
  targets?: GraphNode[];
  omitField?: string;
  /** Shown before the edit button (the board's grip and column menu). */
  actions?: ReactNode;
}) {
  const gist = gistOf(item, collection, today, { omitField, targets });

  return (
    <article data-item-card className="surface-panel min-w-0">
      <div data-item-card-head>
        <Lead item={item} collection={collection} />
        <div className="min-w-0 flex-1">
          <ItemTitle item={item} />
          {gist.about.length > 0 && <p data-item-about>{gist.about.join(" · ")}</p>}
        </div>
      </div>
      {item.excerpt && <p data-item-excerpt>{item.excerpt}</p>}
      <footer data-item-card-footer>
        <div data-item-card-facts>
          {gist.states.map((state) => (
            <EnumValue key={state.field.name} {...state} />
          ))}
          {gist.date && <span>{gist.date}</span>}
          {item.linkCount > 0 && (
            <span data-item-card-links>
              <Network aria-hidden="true" className="size-3.5" />
              {item.linkCount}
              <span className="sr-only"> {item.linkCount === 1 ? "link" : "links"}</span>
            </span>
          )}
        </div>
        <div data-hover-actions>
          {actions}
          <EditItemDialog item={item} collection={collection} />
        </div>
      </footer>
    </article>
  );
}
