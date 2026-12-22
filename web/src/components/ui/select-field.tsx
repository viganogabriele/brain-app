import { Fragment } from "react";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "./select.tsx";

export function SelectField({
  id,
  label,
  value,
  options,
  onChange,
  disabled,
  invalid,
}: {
  id?: string;
  label: string;
  value: string;
  /** Options sharing a `group` are listed together under that heading, in first-seen order. */
  options: { value: string; label: string; group?: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  let empty = "__brain_empty_option__";

  while (options.some((option) => option.value === empty)) empty += "_";

  return (
    <Select
      value={value || empty}
      onValueChange={(next) => onChange(next === empty ? "" : next)}
      disabled={disabled}
    >
      <SelectTrigger id={id} data-field-control aria-label={label} aria-invalid={invalid}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {[...new Set(options.map((option) => option.group))].map((group) => {
          const items = options
            .filter((option) => option.group === group)
            .map((option) => (
              <SelectItem key={option.value} value={option.value || empty}>
                {option.label}
              </SelectItem>
            ));

          return group === undefined ? (
            <Fragment key="__ungrouped">{items}</Fragment>
          ) : (
            <SelectGroup key={group}>
              <SelectLabel>{group}</SelectLabel>
              {items}
            </SelectGroup>
          );
        })}
      </SelectContent>
    </Select>
  );
}
