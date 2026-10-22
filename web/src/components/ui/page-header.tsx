import type { ReactNode } from "react";

export function PageHeader({
  title,
  icon,
  count,
  description,
  children,
}: {
  title: ReactNode;
  icon?: ReactNode;
  count?: number;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-4 pb-1">
      <div className="min-w-0 space-y-1.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {icon}
          <h1 className="truncate text-3xl font-normal tracking-tight md:text-4xl">{title}</h1>
          {count !== undefined && (
            <span className="rounded-full bg-raised px-3 py-1 text-xs tabular-nums text-subtle-foreground">
              {count}
            </span>
          )}
        </div>
        {description && <div className="text-sm text-muted-foreground">{description}</div>}
      </div>
      {children}
    </header>
  );
}
