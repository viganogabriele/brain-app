import type { ReactNode } from "react";

export function PageHeader({
  title,
  icon,
  count,
  description,
  children,
}: {
  title: string;
  icon?: ReactNode;
  count?: number;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-2.5 border-b pb-5">
      <div className="min-w-0 space-y-1.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {icon}
          <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
          {count !== undefined && (
            <span className="font-mono text-sm text-muted-foreground">{count}</span>
          )}
        </div>
        {description && <div className="text-sm text-muted-foreground">{description}</div>}
      </div>
      {children}
    </header>
  );
}
