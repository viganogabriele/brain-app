import "../components/collection/collection.css";

import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, FileText, GitFork, Settings } from "lucide-react";
import type { ReactNode } from "react";

import { VaultIcon } from "../components/cockpit/vault-icon.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { SyncIndicator } from "../components/shell/sync-status.tsx";
import { UpdateControl } from "../components/shell/update-control.tsx";
import { UserMenu } from "../components/shell/user-menu.tsx";
import { PageHeader } from "../components/ui/page-header.tsx";
import { useDashboards } from "../lib/cockpit.tsx";
import { collectionTextClass } from "../lib/collections.ts";
import { formatCount } from "../lib/format.ts";
import { useMeta } from "../lib/queries.ts";

export const Route = createFileRoute("/browse")({ component: BrowsePage });

/** What a row shows inside its link. */
function Row({ icon, label, count }: { icon: ReactNode; label: string; count?: number }) {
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
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </>
  );
}

/** The phone's sidebar: everything Home and Tasks do not already hold, in the same groups. */
function BrowsePage() {
  const meta = useMeta();
  const spaces = useDashboards().dashboards.slice(1);
  const collections = meta.data?.collections.filter((collection) => !collection.doneField) ?? [];

  return (
    <div className="page-content">
      <PageHeader title="Browse">
        <UserMenu compact />
      </PageHeader>
      <ReadState pending={meta.isPending} error={meta.error} retry={() => void meta.refetch()} />
      <nav aria-label="Browse" data-browse-nav>
        {spaces.length > 0 && (
          <section aria-label="Spaces">
            <h2>Spaces</h2>
            <div>
              {spaces.map((space) => (
                <Link key={space.path} to="/d/$name" params={{ name: space.name }}>
                  <Row
                    icon={<VaultIcon name={space.meta.icon} className="size-5 text-primary" />}
                    label={space.meta.title}
                  />
                </Link>
              ))}
            </div>
          </section>
        )}
        <section aria-label="Library">
          <h2>Library</h2>
          <div>
            {collections.map((collection) => (
              <Link key={collection.name} to="/c/$name" params={{ name: collection.name }}>
                <Row
                  icon={
                    <VaultIcon
                      name={collection.icon}
                      className={`size-5 ${collectionTextClass[collection.color]}`}
                    />
                  }
                  label={collection.label}
                  count={collection.count}
                />
              </Link>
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
        <section aria-label="App">
          <h2>App</h2>
          <div>
            <Link to="/customize">
              <Row icon={<Settings aria-hidden="true" className="size-5" />} label="Settings" />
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
