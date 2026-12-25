import "../components/collection/collection.css";

import type { Collection } from "@brain/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, FileText, GitFork, Lock, Settings } from "lucide-react";
import type { ReactNode } from "react";

import { VaultIcon } from "../components/cockpit/vault-icon.tsx";
import { CollectionIdentity } from "../components/collection/collection-identity.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { SyncIndicator } from "../components/shell/sync-status.tsx";
import { UpdateControl } from "../components/shell/update-control.tsx";
import { UserMenu } from "../components/shell/user-menu.tsx";
import { Button } from "../components/ui/button.tsx";
import { PageHeader } from "../components/ui/page-header.tsx";
import { formatCount } from "../lib/format.ts";
import { useMeta } from "../lib/queries.ts";
import { useSpaces } from "../lib/spaces.ts";

export const Route = createFileRoute("/browse")({ component: BrowsePage });

/** What a row shows inside its link. */
function Row({
  icon,
  label,
  count,
  locked,
}: {
  icon: ReactNode;
  label: string;
  count?: number;
  /** Everything inside is private and hidden. */
  locked?: boolean;
}) {
  return (
    <>
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && (
        <span className="text-sm tabular-nums text-muted-foreground">
          <span className="sr-only">, </span>
          {formatCount(count)}
        </span>
      )}
      {locked && <Lock role="img" aria-label="private" className="size-4 text-muted-foreground" />}
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </>
  );
}

function CollectionLink({ collection, space }: { collection: Collection; space?: string }) {
  const locked = collection.count === 0 && Boolean(collection.hiddenCount);

  return (
    <Link to="/c/$name" params={{ name: collection.name }} data-nested={space !== undefined}>
      <Row
        icon={<CollectionIdentity collection={collection} className="size-5" />}
        // A space named after its collection would show the same word twice.
        label={
          collection.label.toLowerCase() === space?.toLowerCase()
            ? `All ${collection.label.toLowerCase()}`
            : collection.label
        }
        count={locked ? undefined : collection.count}
        locked={locked}
      />
    </Link>
  );
}

/** The phone's sidebar: everything Home and Tasks do not already hold, in the same groups. */
function BrowsePage() {
  const meta = useMeta();
  const { spaces, loose } = useSpaces();
  const problems = meta.data?.problemCount ?? 0;

  return (
    <div className="page-content">
      <PageHeader title="Browse">
        <div className="flex items-center gap-1">
          <span className="relative inline-flex">
            <Button asChild variant="ghost" size="icon">
              <Link
                to="/customize"
                aria-label={
                  problems > 0 ? `Settings, ${formatCount(problems)} problems` : "Settings"
                }
              >
                <Settings aria-hidden="true" />
              </Link>
            </Button>
            {problems > 0 && <span aria-hidden="true" className="foot-dot" data-sync-dot="busy" />}
          </span>
          <UserMenu compact />
        </div>
      </PageHeader>
      <ReadState pending={meta.isPending} error={meta.error} retry={() => void meta.refetch()} />
      <nav aria-label="Browse" data-browse-nav>
        {spaces.length > 0 && (
          <section aria-label="Spaces">
            <h2>Spaces</h2>
            {spaces.map(({ dashboard, collections }) => (
              <div key={dashboard.path}>
                <Link to="/d/$name" params={{ name: dashboard.name }}>
                  <Row
                    icon={<VaultIcon name={dashboard.meta.icon} className="size-5 text-primary" />}
                    label={dashboard.meta.title}
                  />
                </Link>
                {collections.map((collection) => (
                  <CollectionLink
                    key={collection.name}
                    collection={collection}
                    space={dashboard.meta.title}
                  />
                ))}
              </div>
            ))}
          </section>
        )}
        <section aria-label="Whole vault">
          <h2>Whole vault</h2>
          <div>
            {loose.map((collection) => (
              <CollectionLink key={collection.name} collection={collection} />
            ))}
            <Link to="/notes">
              <Row
                icon={<FileText aria-hidden="true" className="size-5" />}
                label="Notes"
                count={meta.data?.notesCount}
              />
            </Link>
            <Link to="/graph">
              <Row icon={<GitFork aria-hidden="true" className="size-5" />} label="Graph" />
            </Link>
          </div>
        </section>
      </nav>
      {meta.data && (
        <div className="flex flex-wrap items-center gap-2">
          <SyncIndicator sync={meta.data.sync} />
          <UpdateControl />
        </div>
      )}
    </div>
  );
}
