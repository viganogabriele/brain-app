import { cn } from "../../lib/utils.ts";

/**
 * The round task checkbox: a ring that fills with the accent and draws its tick, with a short pulse
 * when ticked (CSS only; reduced motion keeps the state change and drops the movement).
 */
export function TaskCheck({
  checked,
  label,
  disabled,
  priority,
  onChange,
  className,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  priority?: "high" | "normal" | "low";
  onChange: (checked: boolean) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-task-check
      data-priority={priority}
      className={cn(className)}
      onClick={(event) => {
        event.stopPropagation();
        onChange(!checked);
      }}
    >
      <span data-task-check-ring aria-hidden="true">
        <svg viewBox="0 0 16 16" data-task-check-tick>
          <path d="M4 8.4 6.8 11 12 5.4" />
        </svg>
      </span>
    </button>
  );
}
