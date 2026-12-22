import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { useEffect, useRef } from "react";

import type { Space } from "../../lib/spaces.ts";
import { usePrefetchPage } from "../../lib/queries.ts";
import { formatCount } from "../../lib/format.ts";
import { VaultIcon } from "../cockpit/vault-icon.tsx";

/**
 * A space and the collections in it, one click apart: the title of the space's page and of every
 * collection it holds. `current` is the collection on screen, or null on the space's own page.
 */
export function SpaceTabs({ space, current }: { space: Space; current: string | null }) {
  const prefetch = usePrefetchPage();
  const { dashboard, collections } = space;
  const tabs = useRef<HTMLElement>(null);

  // On a phone the tabs scroll sideways: the open one is always whole.
  useEffect(() => {
    const nav = tabs.current;
    const tab = nav?.querySelector('[aria-current="page"]');

    if (!nav || !tab) return;
    const [box, open] = [nav.getBoundingClientRect(), tab.getBoundingClientRect()];

    if (open.right > box.right) nav.scrollLeft += open.right - box.right;
    else if (open.left < box.left) nav.scrollLeft -= box.left - open.left;
  }, [current]);

  return (
    <nav ref={tabs} data-space-tabs aria-label={dashboard.meta.title}>
      <Link
        to="/d/$name"
        params={{ name: dashboard.name }}
        aria-current={current === null ? "page" : undefined}
      >
        <VaultIcon name={dashboard.meta.icon} className="size-5 shrink-0" />
        {dashboard.meta.title}
      </Link>
      {collections.map((collection) => {
        const warm = () => prefetch({ to: "/c/$name", params: { name: collection.name } });

        return (
          <Link
            key={collection.name}
            to="/c/$name"
            params={{ name: collection.name }}
            aria-current={current === collection.name ? "page" : undefined}
            onPointerEnter={warm}
            onFocus={warm}
          >
            {/* A space named after its collection would show the same word twice. */}
            {collection.label.toLowerCase() === dashboard.meta.title.toLowerCase()
              ? "All"
              : collection.label}
            <span data-space-tab-count>
              <span className="sr-only">, </span>
              {collection.count === 0 && collection.hiddenCount ? (
                <Lock role="img" aria-label="private" className="size-3.5" />
              ) : (
                formatCount(collection.count)
              )}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
