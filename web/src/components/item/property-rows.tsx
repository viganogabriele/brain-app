import type { Collection, ItemDetail } from "@brain/shared";
import { useState } from "react";

import { fieldLabel, isBlank } from "../collection/presentation.ts";
import { PropertyField } from "../edit/property-field.tsx";
import type { MarkdownProps } from "../markdown/markdown.tsx";

interface Props {
  names: string[];
  item: ItemDetail;
  collection?: Collection;
  today: string;
  resolve: MarkdownProps["resolve"];
}

function Rows({ names, item, collection, today, resolve }: Props) {
  return (
    <dl className="divide-y divide-border">
      {names.map((name) => (
        <div key={name} data-property-row className="min-w-0 py-2.5">
          <dt className="break-words pt-2 text-xs text-muted-foreground">{fieldLabel(name)}</dt>
          <dd>
            <PropertyField
              item={item}
              name={name}
              def={collection?.fields.find((field) => field.name === name)}
              value={item.fields[name]}
              today={today}
              resolve={resolve}
            />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What the item says first; the fields nobody filled in wait behind a button, ready to be filled. */
export function PropertyRows(props: Props) {
  const [open, setOpen] = useState(false);
  // The split is made once per item: a field emptied or filled here stays where the reader left it.

  const [blank] = useState(
    () => new Set(props.names.filter((name) => isBlank(props.item.fields[name]))),
  );

  const filled = props.names.filter((name) => !blank.has(name));
  const empty = props.names.filter((name) => blank.has(name));

  return (
    <>
      {filled.length > 0 && <Rows {...props} names={filled} />}
      {open && <Rows {...props} names={empty} />}
      {empty.length > 0 && (
        <button
          type="button"
          data-property-more
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open
            ? "Hide empty fields"
            : `Add details: ${empty.length} empty ${empty.length === 1 ? "field" : "fields"}`}
        </button>
      )}
    </>
  );
}
