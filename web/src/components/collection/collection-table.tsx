import type { Collection, GraphNode, ItemSummary } from "@brain/shared";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";

import { toast } from "sonner";
import { useSetField } from "../../lib/ops.ts";
import { SelectField } from "../ui/select-field.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { FieldValueView } from "../fields/field-value-view.tsx";
import { Table, TableBody, TableCell, TableHead, TableRow } from "../ui/table.tsx";
import { Avatar } from "../ui/avatar.tsx";
import { isNumber } from "../fields/field-value-view.tsx";
import { Button } from "../ui/button.tsx";
import { EditItemDialog } from "../edit/edit-item-dialog.tsx";
import { ItemRow, ItemTitle } from "./item-card.tsx";
import { TaskCheckbox } from "../edit/task-checkbox.tsx";
import { fieldLabel, goesByName, tableFields, valueLabel, visibleFields } from "./presentation.ts";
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
  const monogram = goesByName(collection) && !collection.doneField;

  const all = visibleFields(collection).filter(
    (field) => field.name !== collection.titleField && field.name !== collection.doneField,
  );

  const fields = allFields ? all : tableFields(collection, items);
  const enums = all.filter((f) => f.type === "enum" && f.values?.length);
  const [selected, setSelected] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const setField = useSetField();
  const definition = enums.find((f) => f.name === key) ?? enums[0];

  const chosen = items
    .slice(0, limit)
    .filter((item) => !item.readonly && selected.includes(item.path));

  async function apply() {
    if (!definition || !value || saving) return;
    setSaving(true);
    let saved = 0;

    for (const item of chosen) {
      try {
        await setField.mutateAsync({
          path: item.path,
          baseHash: item.hash,
          key: definition.name,
          value,
        });
        saved++;
        setSelected((previous) => previous.filter((path) => path !== item.path));
      } catch {
        break;
      }
    }

    setSaving(false);
    toast(`Updated ${saved} of ${chosen.length} items`);
  }

  function selection(item: ItemSummary) {
    return (
      selecting &&
      !item.readonly && (
        <Checkbox
          disabled={saving}
          aria-label={`Select ${item.title}`}
          checked={selected.includes(item.path)}
          onCheckedChange={(checked) =>
            setSelected((current) =>
              checked ? [...current, item.path] : current.filter((path) => path !== item.path),
            )
          }
        />
      )
    );
  }

  const columns = [
    ...(collection.doneField
      ? [{ name: "done", label: "Done", role: "done", type: undefined }]
      : []),
    {
      name: "title",
      label: fieldLabel(collection.titleField ?? "Title"),
      role: "title",
      type: undefined,
    },
    ...fields.map((field) => ({
      name: field.name,
      label: fieldLabel(field.name),
      role: "field",
      type: field.type,
    })),
  ];

  const shown = items.slice(0, limit);

  return (
    <div className="min-w-0 space-y-2">
      <div data-collection-table-tools>
        <span>{items.length === 1 ? "1 item" : `${items.length} items`}</span>
        {selecting && definition && (
          <>
            <SelectField
              label="Bulk field"
              disabled={saving}
              value={definition.name}
              options={enums.map((f) => ({ value: f.name, label: fieldLabel(f.name) }))}
              onChange={(next) => {
                setKey(next);
                setValue("");
              }}
            />
            <SelectField
              label="Bulk value"
              disabled={saving}
              value={value}
              options={[
                { value: "", label: "Choose value" },
                ...(definition.values ?? []).map((v) => ({ label: valueLabel(v), value: v })),
              ]}
              onChange={setValue}
            />
            <Button disabled={!value || !chosen.length || saving} onClick={() => void apply()}>
              {saving ? "Saving…" : `Apply to ${chosen.length}`}
            </Button>
          </>
        )}
        {(all.length > fields.length || allFields) && (
          <Button
            variant="ghost"
            size="sm"
            data-collection-table-fields
            aria-expanded={allFields}
            onClick={() => setAllFields(!allFields)}
          >
            {allFields ? "Show fewer fields" : "Show all fields"}
          </Button>
        )}
        {definition && (
          <Button
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={() => {
              setSelected([]);
              setValue("");
              setSelecting(!selecting);
            }}
          >
            {selecting ? "Cancel selection" : "Bulk edit"}
          </Button>
        )}
      </div>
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
                  data-field-type={column.type}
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
              <TableHead data-column-role="actions">
                <span className="sr-only">Actions</span>
              </TableHead>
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
                    {selection(item)}
                    {monogram && (
                      <Avatar
                        name={item.title}
                        tone={collection.color === "white" ? "neutral" : collection.color}
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <ItemTitle item={item} />
                    </div>
                  </div>
                </TableCell>
                {fields.map((field) => (
                  <TableCell key={field.name} data-column-role="field" data-field-type={field.type}>
                    <FieldValueView
                      compact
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
                <TableCell data-column-role="actions">
                  <EditItemDialog item={item} collection={collection} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div data-collection-phone-list className="grid md:hidden">
        {shown.map((item) => (
          <div className="flex items-center gap-2" key={item.path}>
            {selection(item)}
            <div className="min-w-0 flex-1">
              <ItemRow item={item} collection={collection} today={today} targets={targets} />
            </div>
          </div>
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
