import type { Collection, GraphNode, ItemSummary } from "@brain/shared";

import { fieldText } from "../fields/field-value-view.tsx";
import { ItemCard } from "./item-card.tsx";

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

  const present = [
    ...new Set(
      items.flatMap((item) => {
        const value = fieldText(item.fields[field]);

        return value ? [value] : [];
      }),
    ),
  ].toSorted();

  const declared = definition?.values;
  const columns = (declared ?? present).map((value) => ({ label: value, values: [value] }));
  const outside = declared ? present.filter((value) => !declared.includes(value)) : [];

  if (outside.length) columns.push({ label: "Other", values: outside });

  if (items.some((item) => !fieldText(item.fields[field])))
    columns.push({ label: "(empty)", values: [""] });

  return (
    <div className="flex gap-2.5 overflow-x-auto pb-4">
      {columns.map((column) => {
        const cards = items.filter((item) => column.values.includes(fieldText(item.fields[field])));

        return (
          <section
            key={column.label}
            aria-label={column.label}
            className="w-64 shrink-0 space-y-2 rounded-lg bg-muted p-2"
          >
            <h2 className="flex justify-between p-2 font-semibold">
              {column.label}
              <span className="font-mono">{cards.length}</span>
            </h2>
            {cards.map((item) => (
              <ItemCard
                key={item.path}
                item={item}
                collection={collection}
                today={today}
                targets={targets}
                grip
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}
