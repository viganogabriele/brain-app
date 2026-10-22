import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select.tsx";

export function SelectField({
  label,
  value,
  options,
  onChange,
  disabled,
  invalid,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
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
      <SelectTrigger data-field-control aria-label={label} aria-invalid={invalid}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value || empty}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
