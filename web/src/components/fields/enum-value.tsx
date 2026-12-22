import type { FieldDef } from "@brain/shared";

import { valueLabel, valueTone } from "../collection/presentation.ts";

/** A state in words, with the colour it has everywhere else (badges, cards and board lanes). */
export function EnumValue({ field, value }: { field: FieldDef | undefined; value: string }) {
  return (
    <span data-enum-value data-value-tone={valueTone(field, value)}>
      <span aria-hidden="true" data-enum-dot />
      <span className="truncate">{valueLabel(value)}</span>
    </span>
  );
}
