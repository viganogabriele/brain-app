import type { Collection, Filter, ItemSummary } from "@brain/shared";
import { fieldText } from "../fields/field-value-view.tsx";
import { Button } from "../ui/button.tsx";
import { SelectField } from "../ui/select-field.tsx";
import { Switch } from "../ui/switch.tsx";
import { fieldLabel, visibleFields } from "./presentation.ts";

const operators = [
  { value: "is", label: "Is" },
  { value: "not", label: "Is not" },
  { value: "any", label: "Is any of" },
  { value: "contains", label: "Contains" },
  { value: "empty", label: "Is empty" },
] as const;

export function Conditions({
  collection,
  items,
  conditions,
  onChange,
}: {
  collection: Collection;
  items: ItemSummary[];
  conditions: Filter[];
  onChange: (conditions: Filter[]) => void;
}) {
  const fields = visibleFields(collection);
  const rows: Filter[] = conditions.length ? conditions : [{ field: "", op: "is", values: [] }];

  return (
    <div className="col-span-full grid gap-3">
      {rows.map((row, index) => {
        const field = fields.find((f) => f.name === row.field);

        const options = [
          ...new Set(
            [
              ...(field?.values ?? []),
              ...items.flatMap((item) => [item.fields[row.field]].flat().map(fieldText)),
              ...row.values,
            ].filter(Boolean),
          ),
        ];

        function update(next: Filter) {
          onChange(rows.map((entry, i) => (i === index ? next : entry)));
        }

        return (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">{index ? "And" : "Filter"}</span>
            <SelectField
              label="Filter field"
              value={row.field}
              options={[
                { value: "", label: "All items" },
                ...fields.map((f) => ({ value: f.name, label: fieldLabel(f.name) })),
              ]}
              onChange={(name) => {
                const def = fields.find((f) => f.name === name);

                if (!name) {
                  onChange(rows.filter((_, i) => i !== index));

                  return;
                }

                update({
                  field: name,
                  op: def?.type === "list" ? "contains" : "is",
                  values: def?.type === "boolean" ? ["true"] : [],
                });
              }}
            />
            {field && (
              <>
                <SelectField
                  label="Operator"
                  value={row.op}
                  options={operators.filter(
                    (op) =>
                      (op.value !== "contains" || field.type === "list") &&
                      (op.value !== "any" || field.type !== "boolean"),
                  )}
                  onChange={(value) => {
                    const op = operators.find((o) => o.value === value)?.value ?? "is";
                    update({
                      ...row,
                      op,
                      values:
                        op === "empty"
                          ? []
                          : op === "any"
                            ? row.values
                            : field.type === "boolean"
                              ? [row.values[0] ?? "true"]
                              : row.values.slice(0, 1),
                    });
                  }}
                />
                {row.op !== "empty" &&
                  (field.type === "boolean" ? (
                    <Switch
                      aria-label={fieldLabel(row.field)}
                      checked={row.values[0] === "true"}
                      onCheckedChange={(checked) => update({ ...row, values: [String(checked)] })}
                    />
                  ) : row.op === "any" ? (
                    <div className="flex flex-wrap gap-1">
                      {options.map((value) => (
                        <Button
                          key={value}
                          variant={row.values.includes(value) ? "default" : "outline"}
                          aria-pressed={row.values.includes(value)}
                          onClick={() =>
                            update({
                              ...row,
                              values: row.values.includes(value)
                                ? row.values.filter((v) => v !== value)
                                : [...row.values, value],
                            })
                          }
                        >
                          {value}
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <SelectField
                      label="Filter value"
                      value={row.values[0] ?? ""}
                      options={[
                        { value: "", label: "Any value" },
                        ...options.map((value) => ({ value, label: value })),
                      ]}
                      onChange={(value) => update({ ...row, values: value ? [value] : [] })}
                    />
                  ))}
                <Button
                  variant="ghost"
                  onClick={() => onChange(rows.filter((_, i) => i !== index))}
                >
                  Remove
                </Button>
              </>
            )}
          </div>
        );
      })}
      {conditions.length > 0 && conditions.every((row) => row.field) && (
        <Button
          variant="outline"
          onClick={() =>
            onChange([...conditions, { field: fields[0]?.name ?? "", op: "is", values: [] }])
          }
        >
          Add condition
        </Button>
      )}
    </div>
  );
}
