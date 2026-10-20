import type { ItemSummary } from "@brain/shared";

import { useSetField } from "../../lib/ops.ts";

export function TaskCheckbox({
  item,
  field,
  checked,
  label,
}: {
  item: Pick<ItemSummary, "path" | "hash" | "readonly">;
  field: string;
  checked: boolean;
  label: string;
}) {
  const setField = useSetField();

  return (
    <label className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center">
      <input
        type="checkbox"
        className="size-5 accent-primary focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={label}
        aria-busy={setField.isPending}
        checked={checked}
        disabled={item.readonly}
        onChange={() => {
          if (setField.isPending) return;

          setField.mutate({ path: item.path, key: field, value: !checked, baseHash: item.hash });
        }}
      />
    </label>
  );
}
