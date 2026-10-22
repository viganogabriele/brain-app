import { Link } from "@tanstack/react-router";
import { BrainCircuit } from "lucide-react";
import { cn } from "../../lib/utils.ts";

/** Shared brand anchor for the inset sidebar and phone header. */
export function Brand({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      activeOptions={{ exact: true }}
      className={cn(
        "flex min-h-11 items-center gap-2.5 text-2xl font-medium tracking-tight",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="flex size-9 items-center justify-center rounded-sm bg-primary text-primary-foreground shadow-card"
      >
        <BrainCircuit className="size-5" strokeWidth={1.5} />
      </span>
      brain
    </Link>
  );
}
