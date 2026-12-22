import type { ComponentProps, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconBadge } from "./icon-badge.tsx";

/** Centered, quiet empty state with an optional follow-up action. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center gap-4 rounded-3xl bg-card px-6 py-12 text-center",
        className,
      )}
      {...props}
    >
      <IconBadge icon={icon} size="lg" />
      <div className="max-w-sm space-y-1">
        <p className="text-base font-medium">{title}</p>
        {description && (
          <p className="text-sm text-balance text-subtle-foreground">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}
