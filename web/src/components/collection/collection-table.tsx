import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";

import { FieldValueView } from "../fields/field-value-view.tsx";
import { Table, TableBody, TableCell, TableHead, TableRow } from "../ui/table.tsx";
import { Button } from "../ui/button.tsx";
import { PropertyField } from "../edit/property-field.tsx";
import { ItemCard, ItemTitle } from "./item-card.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";
import { fieldLabel, isPeople, overviewFields, visibleFields } from "./presentation.ts";
import "./collection.css";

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
  const [allFields, setAllFields] = useState(false);
  const [limit, setLimit] = useState(25);
  const people = isPeople(collection);

  const all = visibleFields(collection).filter(
    (field) => field.name !== collection.titleField && field.name !== collection.doneField,
  );

  const fields = allFields ? all : overviewFields(collection);

  const columns = [
    ...(collection.doneField ? [{ name: "done", label: "Done", role: "done" }] : []),
    { name: "title", label: fieldLabel(collection.titleField ?? "Title"), role: "title" },
    ...fields.map((field) => ({ name: field.name, label: fieldLabel(field.name), role: "field" })),
  ];

  const shown = items.slice(0, limit);

  const resolve = (target: string) => {
    const node = targets?.find((entry) => entry.slug === target || entry.id === target);

    return node ? { path: node.id, title: node.title } : null;
  };

  return (
    <div className="min-w-0 space-y-4">
      {all.length > overviewFields(collection).length && (
        <div className="hidden justify-end md:flex">
          <Button
            variant="ghost"
            aria-expanded={allFields}
            onClick={() => setAllFields(!allFields)}
          >
            {allFields ? "Show fewer fields" : "Show all fields"}
          </Button>
        </div>
      )}
      <div
        data-ui="collection-table"
        data-expanded={allFields}
        className="hidden min-w-0 overflow-x-auto rounded-lg border md:block"
      >
        <Table aria-label={collection.label}>
          <thead className="bg-card">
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
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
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
            {shown.map((item) => (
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
                  {people && collection.titleField ? (
                    <PropertyField
                      item={item}
                      display={<ItemTitle item={item} />}
                      name={collection.titleField}
                      def={collection.fields.find((field) => field.name === collection.titleField)}
                      value={item.fields[collection.titleField] ?? item.title}
                      today={today}
                      resolve={resolve}
                    />
                  ) : (
                    <ItemTitle item={item} />
                  )}
                </TableCell>
                {fields.map((field) => (
                  <TableCell key={field.name} data-column-role="field">
                    {people ? (
                      <PropertyField
                        item={item}
                        name={field.name}
                        def={field}
                        value={item.fields[field.name]}
                        today={today}
                        resolve={resolve}
                      />
                    ) : (
                      <FieldValueView
                        field={field}
                        value={item.fields[field.name]}
                        today={today}
                        targets={targets}
                      />
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="grid gap-4 md:hidden">
        {shown.map((item) => (
          <ItemCard
            key={item.path}
            item={item}
            collection={collection}
            today={today}
            targets={targets}
          />
        ))}
      </div>
      {items.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + 25)}>
          Show more ({items.length - limit} remaining)
        </Button>
      )}
    </div>
  );
}
