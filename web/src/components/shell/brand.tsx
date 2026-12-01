import { Link } from "@tanstack/react-router";

import { cn } from "../../lib/utils.ts";

/** The brain orb: a lit sphere in the theme's accents, slowly turning. */
export function BrainOrb({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("brain-orb", className)}>
      <span className="brain-orb-core" />
      <span className="brain-orb-ring" />
    </span>
  );
}

/** Shared brand anchor for the sidebar and phone header. */
export function Brand({ className, subtitle }: { className?: string; subtitle?: string }) {
  return (
    <Link
      to="/"
      activeOptions={{ exact: true }}
      aria-label="brain"
      className={cn("group flex min-h-11 items-center gap-3", className)}
    >
      <BrainOrb className="size-9" />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="font-display text-xl font-semibold tracking-tight">brain</span>
        {subtitle && <span className="truncate text-xs text-muted-foreground">{subtitle}</span>}
      </span>
    </Link>
  );
}
