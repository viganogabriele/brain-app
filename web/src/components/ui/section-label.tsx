import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Quiet section eyebrow, optionally preceded by a numbered index such as (01). */
export function SectionLabel({
  index,
  children,
  className,
  ...props
}: ComponentProps<"p"> & { index?: string | number }) {
  return (
    <p
      data-slot="section-label"
      className={cn("section-label flex items-center gap-2", className)}
      {...props}
    >
      {index !== undefined && (
        <span className="tabular-nums">({String(index).padStart(2, "0")})</span>
      )}
      {children}
    </p>
  );
}

export { SectionLabel as Eyebrow };
