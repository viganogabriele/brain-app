import type { Collection, FieldDef, FieldValue, WritableValue } from "@brain/shared";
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
import { isBlank } from "./values.ts";

type Values = Record<string, WritableValue>;

function NewItemForm({
  collection,
  close,
  onCreated,
}: {
  collection: Collection;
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
    ...collection.fields.filter((field) => field.required && field.name !== titleField),
  ];

  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(defs.flatMap((def) => (def.type === "boolean" ? [[def.name, false]] : []))),
  );

  const [missing, setMissing] = useState<string[]>([]);

  function submit(event: FormEvent) {
    event.preventDefault();

    if (create.isPending) return;

    const absent = defs.flatMap((def) => (isBlank(values[def.name]) ? [def.name] : []));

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
    <form className="space-y-4" onSubmit={submit} noValidate>
      {defs.map((def) => {
        const value: FieldValue | undefined = values[def.name];

        return (
          <div key={def.name} className="space-y-1">
            <p className="font-mono text-sm text-subtle-foreground" aria-hidden="true">
              {def.name} <span className="text-destructive">*</span>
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
          Required: {missing.join(", ")}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={create.isPending} aria-busy={create.isPending}>
          {create.isPending ? "Creating…" : "Create"}
        </Button>
      </DialogFooter>
    </form>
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
        <button
          type="button"
          className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2"
          aria-label="New item"
        >
          <span aria-hidden="true">+</span>
          <span className="hidden md:inline"> New</span>
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New {collection.label}</DialogTitle>
          <DialogDescription>Fill in the required fields to create the item.</DialogDescription>
        </DialogHeader>
        <NewItemForm collection={collection} close={() => setOpen(false)} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  );
}
