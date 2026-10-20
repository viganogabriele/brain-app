import type { Collection, GraphNode, ItemSummary } from "@brain/shared";

import { FieldValueView, isNumber } from "../fields/field-value-view.tsx";
import { Table, TableBody, TableCell, TableHead, TableRow } from "../ui/table.tsx";
import { ItemCard, ItemTitle } from "./item-card.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";

const widths = [
  "w-0",
  "w-1/20",
  "w-1/10",
  "w-3/20",
  "w-1/5",
  "w-1/4",
  "w-3/10",
  "w-7/20",
  "w-2/5",
  "w-9/20",
  "w-1/2",
  "w-11/20",
  "w-3/5",
  "w-13/20",
  "w-7/10",
  "w-3/4",
  "w-4/5",
  "w-17/20",
  "w-9/10",
  "w-19/20",
  "w-full",
];

export function CollectionTable({
  collection,
  items,
  today,
  sort,
  onSort,
  targets,
}: {
  collection: Collection;
  items: ItemSummary[];
  today: string;
  sort: string;
  onSort: (sort: string) => void;
  targets?: GraphNode[];
}) {
  const fields = collection.fields.filter(
    (field) => field.name !== collection.titleField && field.name !== collection.doneField,
  );

  const columns = [
    ...(collection.doneField ? [{ name: "done", label: "Done" }] : []),
    { name: "title", label: collection.titleField ?? "Title" },
    ...fields.map((field) => ({ name: field.name, label: field.name })),
  ];

  const maxima = new Map<string, number>();

  for (const field of fields) {
    if (field.type !== "number") continue;
    let maximum = 0;

    for (const item of items) {
      const value = item.fields[field.name];

      if (isNumber(value)) maximum = Math.max(maximum, value);
    }

    maxima.set(field.name, maximum);
  }

  return (
    <>
      <div className="hidden md:block">
        <Table aria-label={collection.label}>
          <thead className="sticky top-0 bg-card">
            <TableRow>
              {columns.map((column) => (
                <TableHead
                  key={column.name}
                  aria-sort={
                    sort === column.name
                      ? "ascending"
                      : sort === `-${column.name}`
                        ? "descending"
                        : "none"
                  }
                >
                  <button
                    type="button"
                    className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 aria-pressed:bg-muted disabled:opacity-50"
                    onClick={() => onSort(sort === column.name ? `-${column.name}` : column.name)}
                  >
                    {column.label}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </thead>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.path}>
                {collection.doneField && (
                  <TableCell>
                    <TaskCheckbox
                      item={item}
                      field={collection.doneField}
                      checked={item.fields[collection.doneField] === true}
                      label={`Done: ${item.title}`}
                    />
                  </TableCell>
                )}
                <TableCell>
                  <ItemTitle item={item} />
                  <div className="font-mono text-xs text-muted-foreground">{item.slug}</div>
                </TableCell>
                {fields.map((field) => {
                  const value = item.fields[field.name];

                  const maximum = maxima.get(field.name) ?? 0;

                  const width =
                    isNumber(value) && maximum > 0
                      ? Math.round(Math.max(0, Math.min(1, value / maximum)) * 20)
                      : 0;

                  return (
                    <TableCell key={field.name}>
                      <div className={field.type === "number" ? "text-right" : undefined}>
                        <FieldValueView
                          field={field}
                          value={value}
                          today={today}
                          targets={targets}
                        />
                        {field.type === "number" && isNumber(value) && (
                          <div className="mt-1 h-1 w-full rounded bg-muted">
                            <div
                              role="meter"
                              aria-label={`${field.name}: ${value}`}
                              aria-valuenow={value}
                              aria-valuemin={Math.min(0, value)}
                              aria-valuemax={maximum}
                              className={`h-1 rounded bg-primary/30 ${widths[width]}`}
                            />
                          </div>
                        )}
                      </div>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="space-y-2 md:hidden">
        {items.map((item) => (
          <ItemCard
            key={item.path}
            item={item}
            collection={collection}
            today={today}
            targets={targets}
          />
        ))}
      </div>
    </>
  );
}
