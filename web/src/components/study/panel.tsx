import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils.ts";

/** A block of the study page, framed like a dashboard widget. */
export function Panel({
  title,
  icon: Icon,
  area,
  actions,
  children,
}: {
  title: string;
  icon: LucideIcon;
  area: "timer" | "today" | "subjects" | "log" | "activity" | "history";
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} data-study-panel data-area={area} className={cn("widget-card")}>
      <header className="widget-head flex-wrap">
        <span className="widget-icon">
          <Icon aria-hidden="true" className="size-3.5" />
        </span>
        <h2 className="min-w-0 truncate text-sm font-medium tracking-wide text-subtle-foreground">
          {title}
        </h2>
        <span className="flex-1" />
        {actions}
      </header>
      {children}
    </section>
  );
}

/** The dot that stands for a subject; grey when the time has none. */
export function SubjectDot({ color }: { color?: string }) {
  return <span aria-hidden="true" data-tone={color ?? "none"} className="study-dot" />;
}
