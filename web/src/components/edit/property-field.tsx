import type { FieldDef, FieldValue, WritableValue } from "@brain/shared";
import { Lock, Pencil } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { isPlaceholder } from "../collection/presentation.ts";
import { ApiRequestError } from "../../lib/api.ts";
import { useSetField } from "../../lib/ops.ts";
import { PropertyValue } from "../item/property-value.tsx";
import type { MarkdownProps } from "../markdown/markdown.tsx";
import { ValueEditor } from "./value-editors.tsx";
import { isRaw, sameValue } from "./values.ts";

export function PropertyField({
  item,
  name,
  def,
  value,
  today,
  resolve,
  display,
}: {
  item: { path: string; hash: string; readonly: boolean };
  name: string;
  def?: FieldDef;
  value: FieldValue | undefined;
  today: string;
  resolve: MarkdownProps["resolve"];
  display?: ReactNode;
}) {
  const setField = useSetField();
  const [editing, setEditing] = useState(false);
  const baseHash = useRef(item.hash);
  const draftActive = useRef(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (!editing) {
      if (restoreFocus.current) {
        restoreFocus.current = false;
        editButtonRef.current?.focus();
      }

      return;
    }

    const root = editorRef.current;

    const control =
      root?.querySelector<HTMLElement>("input, select") ??
      root?.querySelector<HTMLElement>('button, [role="combobox"]');

    control?.focus();
  }, [editing]);

  if (item.readonly || isRaw(value)) {
    return (
      <div className="space-y-1">
        <PropertyValue
          label={name}
          value={value}
          type={def?.type}
          today={today}
          resolve={resolve}
        />
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          {item.readonly && <Lock aria-hidden="true" className="size-3" />}
          Edit through the chat
        </p>
      </div>
    );
  }

  function save(next: WritableValue) {
    if (sameValue(next, value) || (isPlaceholder(value) && next === null)) {
      setEditing(false);
      draftActive.current = false;

      return;
    }

    setField.mutate(
      { path: item.path, key: name, value: next, baseHash: baseHash.current },
      {
        onSuccess: () => {
          setEditing(false);
          draftActive.current = false;
        },
        onError: (error) => {
          if (error instanceof ApiRequestError && error.status === 409) {
            setEditing(false);
            draftActive.current = false;
            restoreFocus.current = true;
          }
        },
      },
    );
  }

  function startEditing() {
    baseHash.current = item.hash;
    draftActive.current = true;
    setEditing(true);
  }

  return (
    <div className="space-y-1" aria-busy={setField.isPending}>
      {editing ? (
        <div
          ref={editorRef}
          className="min-w-0"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              restoreFocus.current = true;
              setEditing(false);
              draftActive.current = false;
            }
          }}
        >
          <ValueEditor
            name={name}
            def={def}
            value={isPlaceholder(value) ? null : value}
            onStartEditing={() => {
              if (!draftActive.current) {
                baseHash.current = item.hash;
                draftActive.current = true;
              }
            }}
            onChange={() => {}}
            onCommit={save}
          />
        </div>
      ) : (
        <div className="group flex min-h-11 md:min-h-8 min-w-0 items-center justify-between gap-2 rounded-md hover:bg-muted">
          <div className="min-w-0 break-words">
            {display ?? (
              <PropertyValue
                label={name}
                value={value}
                type={def?.type}
                today={today}
                resolve={resolve}
              />
            )}
          </div>
          <button
            ref={editButtonRef}
            type="button"
            className="inline-flex min-h-11 min-w-11 md:min-h-8 md:min-w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-60 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring "
            aria-label={`Edit ${name}`}
            onClick={startEditing}
          >
            <Pencil aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      )}
      {setField.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          Saving…
        </p>
      )}
    </div>
  );
}
