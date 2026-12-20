import { SyncIndicator } from "../components/shell/sync-status.tsx";
import { UpdateControl } from "../components/shell/update-control.tsx";
import { UserMenu } from "../components/shell/user-menu.tsx";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CalendarClock,
  CircleDot,
  ClipboardList,
  FileText,
  Folder,
  GitFork,
  KeyRound,
  ListChecks,
  Paintbrush,
  TriangleAlert,
} from "lucide-react";
import { useDashboards } from "../lib/cockpit.tsx";
import { VaultIcon } from "../components/cockpit/vault-icon.tsx";
import { useMeta } from "../lib/queries.ts";
import { formatCount } from "../lib/format.ts";
import { CollectionIdentity } from "../components/collection/collection-identity.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { Card, CardContent } from "../components/ui/card.tsx";
import { IconBadge } from "../components/ui/icon-badge.tsx";
import { PageHeader } from "../components/ui/page-header.tsx";
import { SectionLabel } from "../components/ui/section-label.tsx";
import "../components/collection/collection.css";

export const Route = createFileRoute("/browse")({ component: BrowsePage });

function BrowsePage() {
  const meta = useMeta();
  const { dashboards } = useDashboards();
  const collections = meta.data?.collections.filter((collection) => !collection.doneField) ?? [];

  return (
    <div className="page-content">
      <PageHeader
        title="Browse"
        description={meta.data?.vaultName}
        icon={<IconBadge icon={Folder} tone="muted" size="lg" />}
      >
        {meta.data && <UpdateControl />}
        {meta.data && <SyncIndicator sync={meta.data.sync} />}
        <UserMenu compact />
      </PageHeader>
      <ReadState pending={meta.isPending} error={meta.error} retry={() => void meta.refetch()} />
      <nav aria-label="Browse" data-browse-nav>
        {dashboards.map((dashboard, index) => (
          <Link
            key={dashboard.path}
            to={index === 0 ? "/" : "/d/$name"}
            params={index === 0 ? {} : { name: dashboard.name }}
            data-browse-workspace-link
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary">
              <VaultIcon name={dashboard.meta.icon} className="size-4" />
            </span>
            <span className="flex-1">{dashboard.meta.title}</span>
            <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
          </Link>
        ))}
        <Link to="/tasks" data-browse-workspace-link data-browse-task>
          <IconBadge icon={ListChecks} tone="muted" />
          <span className="flex-1">Tasks</span>
          <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </Link>
        <Link to="/issues" data-browse-workspace-link data-browse-issues>
          <IconBadge icon={CircleDot} tone="muted" />
          <span className="flex-1">Issues</span>
          <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </Link>
        <Link to="/delegations" data-browse-workspace-link data-browse-delegations>
          <IconBadge icon={ClipboardList} tone="muted" />
          <span className="flex-1">Incarichi</span>
          <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </Link>
        <Link to="/today" data-browse-workspace-link>
          <IconBadge icon={CalendarClock} tone="muted" />
          <span className="flex-1">Today</span>
          <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </Link>
        <div data-browse-library className="space-y-4">
          <SectionLabel index="01">Collections</SectionLabel>
          <div data-browse-collections>
            {collections.map((collection) => (
              <Link
                key={collection.name}
                to="/c/$name"
                params={{ name: collection.name }}
                data-browse-collection-link
                data-collection-color={collection.color}
              >
                <Card>
                  <CardContent>
                    <div className="flex items-center justify-between gap-4">
                      <CollectionIdentity collection={collection} />
                      <ArrowUpRight aria-hidden="true" className="size-5 text-muted-foreground" />
                    </div>
                    <span
                      data-browse-collection-name
                      className="text-lg font-medium tracking-tight"
                    >
                      {collection.label}
                    </span>
                    <div data-browse-collection-number>
                      <span className="sr-only">, </span>
                      {formatCount(collection.count)}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </div>
        <SectionLabel index="02" data-browse-workspace-label>
          Workspace
        </SectionLabel>
        <Link to="/documents" data-browse-workspace-link data-browse-documents>
          <IconBadge icon={FileText} tone="muted" />
          <span className="flex-1">Documents</span>
          <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </Link>
        {meta.data && (
          <Link to="/notes" data-browse-workspace-link data-browse-notes>
            <IconBadge icon={FileText} tone="muted" />
            <span className="flex-1">Notes</span>
            <span className="tabular-nums text-muted-foreground">
              <span className="sr-only">, </span>
              {formatCount(meta.data.notesCount)}
            </span>
            <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
          </Link>
        )}
        <Link to="/graph" data-browse-workspace-link data-browse-graph>
          <IconBadge icon={GitFork} tone="muted" />
          <span className="flex-1">Graph</span>
          <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </Link>
        {meta.data && (
          <Link to="/problems" data-browse-workspace-link data-browse-problems>
            <IconBadge icon={TriangleAlert} tone="muted" />
            <span className="flex-1">Problems</span>
            <span
              className={
                meta.data.problemCount
                  ? "tabular-nums text-warning"
                  : "tabular-nums text-muted-foreground"
              }
            >
              <span className="sr-only">, </span>
              {formatCount(meta.data.problemCount)}
            </span>
            <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
          </Link>
        )}
        <Link to="/access" data-browse-workspace-link>
          <IconBadge icon={KeyRound} tone="muted" />
          <span className="flex-1">MCP access</span>
          <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </Link>
        <Link to="/customize" data-browse-workspace-link>
          <IconBadge icon={Paintbrush} tone="muted" />
          <span className="flex-1">Customize</span>
          <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </Link>
      </nav>
    </div>
  );
}
