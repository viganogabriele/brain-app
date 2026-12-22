import type { Collection, FieldDef, FieldValue, WritableValue } from "@brain/shared";
import "./edit.css";
import { Plus } from "lucide-react";
import { fieldLabel } from "../collection/presentation.ts";
import { IconBadge } from "../ui/icon-badge.tsx";
import { useState, type FormEvent } from "react";

import { useCreateItem } from "../../lib/ops.ts";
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
import { isBlank, isRaw } from "./values.ts";

type Values = Record<string, WritableValue>;

function NewItemForm({
  collection,
  initial,
  close,
  onCreated,
}: {
  collection: Collection;
  initial?: Values;
  close: () => void;
  onCreated?: (path: string) => void;
}) {
  const create = useCreateItem();
  const titleField = collection.titleField ?? "title";

  const titleDef: FieldDef = collection.fields.find((field) => field.name === titleField) ?? {
    name: titleField,
    type: "text",
    values: null,
    required: true,
    staleAfterDays: null,
    agenda: false,
    declared: false,
  };

  const defs = [
    titleDef,
    ...collection.fields.filter(
      (field) =>
        field.name !== titleField &&
        (field.required || Object.hasOwn(collection.templateFields ?? {}, field.name)),
    ),
  ];

  const [values, setValues] = useState<Values>(() => ({
    ...Object.fromEntries(
      defs.flatMap((def) => {
        const preset = collection.templateFields?.[def.name];

        if (
          def.name !== titleField &&
          !def.required &&
          def.type !== "enum" &&
          preset != null &&
          !isRaw(preset)
        )
          return [[def.name, preset]];

        return def.type === "boolean" ? [[def.name, false]] : [];
      }),
    ),
    ...initial,
  }));

  const [missing, setMissing] = useState<string[]>([]);

  function submit(event: FormEvent) {
    event.preventDefault();

    if (create.isPending) return;

    const absent = defs.flatMap((def) =>
      (def.required || def.name === titleField) && isBlank(values[def.name]) ? [def.name] : [],
    );

    setMissing(absent);

    if (absent.length > 0) return;

    create.mutate(
      { collection: collection.name, fields: values },
      {
        onSuccess: (result) => {
          close();

          if (result.path) {
            onCreated?.(result.path);
          }
        },
      },
    );
  }

  return (
    <form className="space-y-6" onSubmit={submit} noValidate data-item-edit-form>
      {defs.map((def) => {
        const value: FieldValue | undefined = values[def.name];

        return (
          <div key={def.name} className="space-y-2">
            <p className="text-xs font-medium text-subtle-foreground" aria-hidden="true">
              {fieldLabel(def.name)}{" "}
              {(def.required || def.name === titleField) && (
                <span className="text-destructive">*</span>
              )}
            </p>
            <ValueEditor
              name={def.name}
              def={def}
              value={value}
              invalid={missing.includes(def.name)}
              onChange={(next) => setValues((current) => ({ ...current, [def.name]: next }))}
              onCommit={() => {}}
            />
          </div>
        );
      })}
      {missing.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          Required: {missing.map(fieldLabel).join(", ")}
        </p>
      )}
      <div data-edit-dialog-actions>
        <DialogFooter>
          <Button type="submit" disabled={create.isPending} aria-busy={create.isPending}>
            {create.isPending ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
      </div>
    </form>
  );
}

/** The new-item form in a dialog opened by its caller, with some values already filled in. */
export function NewItemFormDialog({
  collection,
  initial,
  open,
  onOpenChange,
  onCreated,
}: {
  collection: Collection;
  initial?: Values;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (path: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-item-dialog>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <IconBadge icon={Plus} tone="muted" />
            <DialogTitle>Add to {collection.label}</DialogTitle>
          </div>
          <DialogDescription>Fill in the required fields to create the item.</DialogDescription>
        </DialogHeader>
        {open && (
          <NewItemForm
            collection={collection}
            initial={initial}
            close={() => onOpenChange(false)}
            onCreated={onCreated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function NewItemDialog({
  collection,
  onCreated,
}: {
  collection: Collection;
  onCreated?: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" aria-label="New item" data-new-item>
          <Plus aria-hidden="true" />
          <span>New item</span>
        </Button>
      </DialogTrigger>
      <DialogContent data-item-dialog>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <IconBadge icon={Plus} tone="muted" />
            <DialogTitle>Add to {collection.label}</DialogTitle>
          </div>
          <DialogDescription>Fill in the required fields to create the item.</DialogDescription>
        </DialogHeader>
        <NewItemForm collection={collection} close={() => setOpen(false)} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  );
}
