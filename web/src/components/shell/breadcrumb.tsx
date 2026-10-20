import { Link, useLocation } from "@tanstack/react-router";

import { useMeta } from "../../lib/queries.ts";

export function Breadcrumb() {
  const path = useLocation({ select: (location) => location.pathname });
  const { data: meta } = useMeta();
  const segments = path.split("/").slice(1).map(decodeURIComponent);
  let label = segments[0] ? segments[0].charAt(0).toUpperCase() + segments[0].slice(1) : "Today";

  if (segments[0] === "c") {
    label =
      meta?.collections.find((collection) => collection.name === segments[1])?.label ??
      segments[1] ??
      "Collection";
  } else if (segments[0] === "items") {
    label = segments.slice(1).join("/");
  }

  return (
    <nav
      aria-label="Breadcrumb"
      className="flex min-w-0 items-center gap-2 text-sm text-subtle-foreground"
    >
      <Link to="/" activeOptions={{ exact: true }}>
        Today
      </Link>
      {path !== "/" && (
        <>
          <span aria-hidden="true">›</span>
          <span aria-current="page" className="truncate">
            {label}
          </span>
        </>
      )}
    </nav>
  );
}
