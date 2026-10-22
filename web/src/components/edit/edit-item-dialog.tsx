import type { Collection, ItemSummary, WritableValue } from "@brain/shared";
import "./edit.css";
import { IconBadge } from "../ui/icon-badge.tsx";
import { Pencil } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useSetFields } from "../../lib/ops.ts";
import { fieldLabel, isPeople, visibleFields } from "../collection/presentation.ts";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog.tsx";
import { ValueEditor } from "./value-editors.tsx";
import { isBlank, isRaw, sameValue } from "./values.ts";

type Draft = Record<string, WritableValue>;

function EditItemForm({
  item,
  collection,
  close,
}: {
  item: ItemSummary;
  collection: Collection;
  close: () => void;
}) {
  const write = useSetFields();
  const [base] = useState(() => ({ hash: item.hash, fields: item.fields }));
  const definitions = visibleFields(collection).filter((field) => !isRaw(base.fields[field.name]));

  const [values, setValues] = useState<Draft>(() =>
    Object.fromEntries(
      definitions.map((field) => {
        const value = base.fields[field.name];

        return [field.name, isRaw(value) || value === undefined ? null : value];
      }),
    ),
  );

  const [missing, setMissing] = useState<string[]>([]);

  function submit(event: FormEvent) {
    event.preventDefault();

    if (write.isPending) return;

    const required = definitions.flatMap((field) =>
      field.required && isBlank(values[field.name]) ? [field.name] : [],
    );

    setMissing(required);

    if (required.length) return;
    const fields: Draft = {};

    for (const field of definitions) {
      const next = values[field.name] ?? null;

      if (!sameValue(next, base.fields[field.name])) fields[field.name] = next;
    }

    if (!Object.keys(fields).length) {
      close();

      return;
    }

    write.mutate({ path: item.path, baseHash: base.hash, fields }, { onSuccess: close });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6" data-item-edit-form>
      <div className="edit-form-grid">
        {definitions.map((field) => (
          <div key={field.name} className="min-w-0 space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              {fieldLabel(field.name)}
              {field.required && <span aria-hidden="true"> *</span>}
            </p>
            <ValueEditor
              name={field.name}
              def={field}
              value={values[field.name]}
              invalid={missing.includes(field.name)}
              onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))}
              onCommit={() => {}}
            />
          </div>
        ))}
      </div>
      {missing.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          Required: {missing.map(fieldLabel).join(", ")}
        </p>
      )}
      {write.isError && (
        <p role="alert" className="text-sm text-destructive">
          {write.error.message} Your draft is still here.
        </p>
      )}
      <div data-edit-dialog-actions>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={write.isPending}>
            Cancel
          </Button>
          <Button type="submit" disabled={write.isPending}>
            {write.isPending ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </div>
    </form>
  );
}

export function EditItemDialog({
  item,
  collection,
}: {
  item: ItemSummary;
  collection: Collection;
}) {
  const [open, setOpen] = useState(false);
  const label = isPeople(collection) ? "Edit person" : "Edit details";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={item.readonly}
          aria-label={`${label}: ${item.title}`}
        >
          <Pencil aria-hidden="true" />
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent data-item-dialog>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <IconBadge icon={Pencil} tone="muted" />
            <DialogTitle>{label}</DialogTitle>
          </div>
          <DialogDescription>{item.title}</DialogDescription>
        </DialogHeader>
        {open && (
          <EditItemForm
            key={item.path}
            item={item}
            collection={collection}
            close={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
