import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";

import { FieldValueView } from "../fields/field-value-view.tsx";
import { Table, TableBody, TableCell, TableHead, TableRow } from "../ui/table.tsx";
import { Avatar } from "../ui/avatar.tsx";
import { isNumber } from "../fields/field-value-view.tsx";
import { Button } from "../ui/button.tsx";
import { EditItemDialog } from "../edit/edit-item-dialog.tsx";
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

  return (
    <div className="min-w-0 space-y-4">
      {all.length > overviewFields(collection).length && (
        <div data-collection-table-fields className="hidden justify-end md:flex">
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
        className="surface-panel hidden min-w-0 overflow-x-auto p-2 md:block"
      >
        <Table aria-label={collection.label}>
          <thead>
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
              {people && (
                <TableHead data-column-role="actions">
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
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
                  <div className="flex min-w-0 items-center gap-3">
                    {people && (
                      <Avatar
                        name={item.title}
                        tone={collection.color === "white" ? "neutral" : collection.color}
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <ItemTitle item={item} />
                      <span data-collection-table-slug>{item.slug}</span>
                    </div>
                  </div>
                </TableCell>
                {fields.map((field) => (
                  <TableCell key={field.name} data-column-role="field" data-field-type={field.type}>
                    <FieldValueView
                      field={field}
                      value={item.fields[field.name]}
                      today={today}
                      targets={targets}
                    />
                    {field.type === "number" && isNumber(item.fields[field.name]) && (
                      <progress
                        data-collection-number-track
                        aria-hidden="true"
                        value={Math.max(0, Number(item.fields[field.name]))}
                        max={Math.max(
                          1,
                          ...items.map((row) => Number(row.fields[field.name]) || 0),
                        )}
                      />
                    )}
                  </TableCell>
                ))}
                {people && (
                  <TableCell data-column-role="actions">
                    <EditItemDialog item={item} collection={collection} />
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div data-collection-phone-list className="grid gap-4 md:hidden">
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
