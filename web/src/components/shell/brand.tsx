import { Link } from "@tanstack/react-router";

import { cn } from "../../lib/utils.ts";

/** The brain orb: a lit sphere in the theme's accents, still. */
export function BrainOrb({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("brain-orb", className)}>
      <span className="brain-orb-core" />
      <span className="brain-orb-ring" />
    </span>
  );
}

/** Shared brand anchor for the sidebar and phone header. */
export function Brand({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      activeOptions={{ exact: true }}
      className={cn("group flex min-h-10 items-center gap-2.5", className)}
    >
      <BrainOrb className="size-7" />
      <span className="font-display text-lg font-semibold tracking-tight">brain</span>
    </Link>
  );
}
