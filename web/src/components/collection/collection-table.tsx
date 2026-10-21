import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { ArrowDown, ArrowUp } from "lucide-react";

import { FieldValueView, isNumber } from "../fields/field-value-view.tsx";
import { Table, TableBody, TableCell, TableHead, TableRow } from "../ui/table.tsx";
import { ItemCard, ItemTitle } from "./item-card.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";
import "./collection.css";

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
    ...(collection.doneField ? [{ name: "done", label: "Done", role: "done" }] : []),
    { name: "title", label: collection.titleField ?? "Title", role: "title" },
    ...fields.map((field) => ({ name: field.name, label: field.name, role: "field" })),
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
      <div
        data-ui="collection-table"
        className="hidden min-w-0 overflow-x-auto rounded-lg border md:block"
      >
        <Table aria-label={collection.label}>
          <thead className="sticky top-0 z-10 bg-card">
            <TableRow>
              {columns.map((column) => (
                <TableHead
                  key={column.name}
                  data-column-role={column.role}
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
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-subtle-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    onClick={() => onSort(sort === column.name ? `-${column.name}` : column.name)}
                  >
                    {column.label}
                    {sort === column.name ? (
                      <ArrowUp aria-hidden="true" className="size-3.5" />
                    ) : sort === `-${column.name}` ? (
                      <ArrowDown aria-hidden="true" className="size-3.5" />
                    ) : null}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </thead>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.path}>
                {collection.doneField && (
                  <TableCell data-column-role="done">
                    <TaskCheckbox
                      item={item}
                      field={collection.doneField}
                      checked={item.fields[collection.doneField] === true}
                      label={`Done: ${item.title}`}
                    />
                  </TableCell>
                )}
                <TableCell data-column-role="title">
                  <ItemTitle item={item} />
                  <div
                    className="truncate font-mono text-xs text-muted-foreground"
                    title={item.slug}
                  >
                    {item.slug}
                  </div>
                </TableCell>
                {fields.map((field) => {
                  const value = item.fields[field.name];

                  const maximum = maxima.get(field.name) ?? 0;

                  const width =
                    isNumber(value) && maximum > 0
                      ? Math.round(Math.max(0, Math.min(1, value / maximum)) * 20)
                      : 0;

                  return (
                    <TableCell key={field.name} data-column-role="field">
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
