import "./shell.css";
import { Link, useLocation } from "@tanstack/react-router";
import { motion } from "motion/react";

import { useDelegations, useMeta, usePrefetchPage } from "../../lib/queries.ts";

/** Pages that belong together: one entry in the sidebar, tabs at the top of the page. */
export const HUBS = {
  tasks: [
    { to: "/tasks", label: "Tasks" },
    { to: "/today", label: "Today" },
    { to: "/issues", label: "Issues" },
    { to: "/delegations", label: "Delegations" },
  ],
  notes: [
    { to: "/notes", label: "Notes" },
    { to: "/documents", label: "Documents" },
  ],
  settings: [
    { to: "/customize", label: "Appearance" },
    { to: "/access", label: "AI agents" },
    { to: "/problems", label: "Problems" },
  ],
} as const;

export type Hub = keyof typeof HUBS;

export function hubFor(pathname: string): Hub | null {
  if (HUBS.tasks.some((page) => page.to === pathname)) return "tasks";

  if (HUBS.notes.some((page) => page.to === pathname)) return "notes";

  return HUBS.settings.some((page) => page.to === pathname) ? "settings" : null;
}

const TITLE = { tasks: "Tasks", notes: "Notes", settings: "Settings" } as const;

/** The tabs of the hub on screen. They are the page's visible title, so its own heading stays quiet. */
export function HubTabs() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const hub = hubFor(pathname);

  return hub ? <Tabs hub={hub} pathname={pathname} /> : null;
}

function Tabs({ hub, pathname }: { hub: Hub; pathname: string }) {
  const prefetch = usePrefetchPage();
  const register = useDelegations(hub === "tasks").data;
  const problems = useMeta().data?.problemCount ?? 0;

  // The register is a page of its own only for vaults that keep one.
  const pages = HUBS[hub].filter(
    (page) => page.to !== "/delegations" || register?.found || pathname === page.to,
  );

  return (
    <nav data-hub-tabs aria-label={TITLE[hub]}>
      {pages.map((page) => {
        const active = page.to === pathname;

        return (
          <Link
            key={page.to}
            to={page.to}
            aria-current={active ? "page" : undefined}
            onPointerEnter={() => prefetch(page)}
            onFocus={() => prefetch(page)}
          >
            {page.label}
            {page.to === "/problems" && problems > 0 && (
              <span data-hub-badge>
                <span className="sr-only">, </span>
                {problems}
              </span>
            )}
            {active && (
              <motion.span
                layoutId={`hub-${hub}`}
                aria-hidden="true"
                data-hub-active
                transition={{ type: "spring", stiffness: 500, damping: 42 }}
              />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
