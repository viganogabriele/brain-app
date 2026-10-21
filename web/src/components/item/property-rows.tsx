import type { Collection, ItemDetail } from "@brain/shared";

import { fieldLabel } from "../collection/presentation.ts";
import { PropertyField } from "../edit/property-field.tsx";
import type { MarkdownProps } from "../markdown/markdown.tsx";

export function PropertyRows({
  names,
  item,
  collection,
  today,
  resolve,
}: {
  names: string[];
  item: ItemDetail;
  collection?: Collection;
  today: string;
  resolve: MarkdownProps["resolve"];
}) {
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
