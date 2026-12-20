import { Link, useLocation } from "@tanstack/react-router";

import { useDashboards } from "../../lib/cockpit.tsx";
import { useItem, useMeta } from "../../lib/queries.ts";

function ItemCrumbs({ path }: { path: string }) {
  const { data: item } = useItem(path);
  const { data: meta } = useMeta();
  const collection = meta?.collections.find((entry) => entry.name === item?.collection);

  return (
    <>
      {item && (
        <>
          {item.collection ? (
            <Link className="shrink-0" to="/c/$name" params={{ name: item.collection }}>
              {collection?.label ?? item.collection}
            </Link>
          ) : (
            <Link className="shrink-0" to="/notes">
              Notes
            </Link>
          )}
          <span aria-hidden="true">›</span>
        </>
      )}
      <span aria-current="page" className="truncate">
        {item?.title ?? path}
      </span>
    </>
  );
}

export function Breadcrumb() {
  const path = useLocation({ select: (location) => location.pathname });
  const { data: meta } = useMeta();
  const { dashboards } = useDashboards();
  const home = dashboards[0]?.meta.title ?? "Home";
  const segments = path.split("/").slice(1).map(decodeURIComponent);
  let label = segments[0] ? segments[0].charAt(0).toUpperCase() + segments[0].slice(1) : home;

  if (segments[0] === "c") {
    label =
      meta?.collections.find((collection) => collection.name === segments[1])?.label ??
      segments[1] ??
      "Collection";
  } else if (segments[0] === "d") {
    label =
      dashboards.find((dashboard) => dashboard.name === segments[1])?.meta.title ??
      segments[1] ??
      "Space";
  } else if (segments[0] === "items") {
    label = segments.slice(1).join("/");
  } else if (segments[0] === "delegations") {
    label = "Incarichi";
  } else if (segments[0] === "access") {
    label = "MCP access";
  }

  return (
    <nav
      aria-label="Breadcrumb"
      className="flex min-w-0 items-center gap-3 text-sm text-subtle-foreground [&_a]:transition-colors [&_a:hover]:text-foreground [&_[aria-current=page]]:text-foreground"
    >
      <Link className="shrink-0" to="/" activeOptions={{ exact: true }}>
        {home}
      </Link>
      {path !== "/" && (
        <>
          <span aria-hidden="true">›</span>
          {segments[0] === "items" ? (
            <ItemCrumbs path={segments.slice(1).join("/")} />
          ) : (
            <span aria-current="page" className="truncate">
              {label}
            </span>
          )}
        </>
      )}
    </nav>
  );
}
