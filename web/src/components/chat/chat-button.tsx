import type { ComponentProps } from "react";

import { cn } from "../../lib/utils.ts";

export function ChatButton({
  className,
  primary = false,
  type = "button",
  ...props
}: ComponentProps<"button"> & { primary?: boolean }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4",
        primary
          ? "bg-primary text-primary-foreground hover:bg-primary/90"
          : "border bg-muted hover:bg-accent",
        className,
      )}
      {...props}
    />
  );
}
