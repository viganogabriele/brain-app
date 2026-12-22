import { Link } from "@tanstack/react-router";

import { useTheme } from "../../lib/cockpit.tsx";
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
  const { appName } = useTheme();

  return (
    <Link
      to="/"
      activeOptions={{ exact: true }}
      aria-label={appName ? `${appName}, home` : "Home"}
      className={cn("group flex min-h-10 min-w-0 items-center gap-2.5", className)}
    >
      <BrainOrb className="size-7 shrink-0" />
      <span className="truncate font-display text-lg font-semibold tracking-tight">{appName}</span>
    </Link>
  );
}
