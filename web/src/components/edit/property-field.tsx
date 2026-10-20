import type { FieldDef, FieldValue, WritableValue } from "@brain/shared";
import { Lock } from "lucide-react";
import { useRef, useState } from "react";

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
}: {
  item: { path: string; hash: string; readonly: boolean };
  name: string;
  def?: FieldDef;
  value: FieldValue | undefined;
  today: string;
  resolve: MarkdownProps["resolve"];
}) {
  const setField = useSetField();
  const [attempt, setAttempt] = useState(0);
  const baseHash = useRef(item.hash);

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
    if (sameValue(next, value)) return;

    setField.mutate(
      { path: item.path, key: name, value: next, baseHash: baseHash.current },
      { onError: () => setAttempt((count) => count + 1) },
    );
  }

  return (
    <div className="space-y-1" aria-busy={setField.isPending}>
      <ValueEditor
        key={attempt}
        name={name}
        def={def}
        value={value}
        onStartEditing={() => {
          baseHash.current = item.hash;
        }}
        onChange={() => {}}
        onCommit={save}
      />
      <p role="status" className="text-xs text-muted-foreground">
        {setField.isPending ? "Saving…" : ""}
      </p>
    </div>
  );
}
