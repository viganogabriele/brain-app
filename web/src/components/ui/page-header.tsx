import { useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { hubFor } from "../shell/hubs.tsx";

/**
 * The top of a page: its title, one line about it and its actions. Under the tabs of a hub the tab is
 * already the title, so the heading stays for screen readers only.
 */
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
  const tabbed = useLocation({ select: (location) => hubFor(location.pathname) !== null });

  return (
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 space-y-1">
        <div className={tabbed ? "sr-only" : "flex min-w-0 items-center gap-2.5"}>
          {icon}
          <h1 className="truncate text-2xl font-normal tracking-tight md:text-3xl">{title}</h1>
          {count !== undefined && (
            <span className="text-lg tabular-nums text-muted-foreground">{count}</span>
          )}
        </div>
        {description && <div className="text-sm text-muted-foreground">{description}</div>}
      </div>
      {children}
    </header>
  );
}
