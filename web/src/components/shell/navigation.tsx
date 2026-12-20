import { ScrollArea } from "../ui/scroll-area.tsx";
import { UserMenu } from "./user-menu.tsx";
import type { Collection, Meta } from "@brain/shared";
import { isDelegationOpen } from "@brain/shared";
import { Link, useLocation } from "@tanstack/react-router";
import {
  CalendarClock,
  CircleDot,
  ClipboardList,
  FileText,
  GitFork,
  KeyRound,
  LayoutGrid,
  ListChecks,
  Paintbrush,
  Plus,
  Search,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { motion } from "motion/react";
import { z } from "zod";
import type { ReactNode } from "react";

import { collectionTextClass } from "../../lib/collections.ts";
import { useDashboards, useTheme } from "../../lib/cockpit.tsx";
import { formatCount } from "../../lib/format.ts";
import { useDelegations, usePrefetchPage } from "../../lib/queries.ts";
import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { useIssues } from "../../lib/issues.ts";
import { useTasks } from "../../lib/tasks.ts";
import { VaultIcon } from "../cockpit/vault-icon.tsx";
import { NewDashboardDialog } from "../cockpit/new-dashboard-dialog.tsx";
import { Brand } from "./brand.tsx";
import { Badge } from "../ui/badge.tsx";

function CollectionIcon({ collection }: { collection: Collection }) {
  return (
    <VaultIcon
      name={collection.icon === "folder" ? "folder" : collection.icon}
      className={`size-4 shrink-0 ${collectionTextClass[collection.color]}`}
    />
  );
}

const rowClass =
  "nav-row relative flex min-h-13 items-center gap-3 rounded-full px-4 text-sm text-subtle-foreground transition-colors hover:text-foreground aria-[current=page]:text-foreground desk:min-h-10";

/** The moving pill behind the active sidebar entry. */
function ActivePill() {
  return (
    <motion.span
      layoutId="nav-active"
      aria-hidden="true"
      className="nav-active absolute inset-0 -z-10 rounded-full"
      transition={{ type: "spring", stiffness: 500, damping: 40 }}
    />
  );
}

type NavTarget =
  | {
      to:
        | "/tasks"
        | "/issues"
        | "/delegations"
        | "/today"
        | "/graph"
        | "/documents"
        | "/notes"
        | "/problems"
        | "/access"
        | "/customize";
    }
  | { to: "/c/$name"; params: { name: string } };

function NavLink({
  target,
  exact,
  icon,
  label,
  trailing,
}: {
  target: NavTarget;
  exact?: boolean;
  icon: ReactNode;
  label: ReactNode;
  trailing?: ReactNode;
}) {
  const prefetchData = usePrefetchPage();

  const prefetch = (page: NavTarget) => {
    prefetchData(page);

    // The 3D graph is its own, larger chunk, loaded by the page only once it renders.
    if (page.to === "/graph") void import("../graph/graph-3d.tsx").catch(() => undefined);
  };

  return (
    <Link
      {...target}
      onPointerEnter={() => prefetch(target)}
      onFocus={() => prefetch(target)}
      onTouchStart={() => prefetch(target)}
      activeOptions={{ exact: exact ?? false }}
      className={rowClass}
      activeProps={{ "aria-current": "page" }}
    >
      {({ isActive }: { isActive: boolean }) => (
        <>
          {isActive && <ActivePill />}
          {icon}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {trailing}
        </>
      )}
    </Link>
  );
}

const count = (value: number) => (
  <span className="text-xs tabular-nums text-muted-foreground">
    <span className="sr-only">, </span>
    {formatCount(value)}
  </span>
);

function CollectionLinks({ meta }: { meta: Meta }) {
  return (
    <>
      {meta.collections
        .filter((collection) => !collection.doneField)
        .map((collection) => (
          <NavLink
            key={collection.name}
            target={{ to: "/c/$name", params: { name: collection.name } }}
            icon={<CollectionIcon collection={collection} />}
            label={collection.label}
            trailing={count(collection.count)}
          />
        ))}
    </>
  );
}

function NotesLink({ count: notes }: { count: number }) {
  return (
    <NavLink
      target={{ to: "/notes" }}
      icon={<FileText aria-hidden="true" className="size-4" />}
      label="Notes"
      trailing={count(notes)}
    />
  );
}

function TasksLink() {
  const tasks = useTasks();
  const open = tasks.data?.filter((task) => !task.done).length ?? 0;

  return (
    <NavLink
      target={{ to: "/tasks" }}
      icon={<ListChecks aria-hidden="true" className="size-4" />}
      label="Tasks"
      trailing={open > 0 ? count(open) : null}
    />
  );
}

function IssuesLink() {
  const issues = useIssues();

  const open =
    issues.data?.filter((issue) => !issue.archived && issue.status !== "done").length ?? 0;

  return (
    <NavLink
      target={{ to: "/issues" }}
      icon={<CircleDot aria-hidden="true" className="size-4" />}
      label="Issues"
      trailing={open > 0 ? count(open) : null}
    />
  );
}

function DelegationsLink() {
  const delegations = useDelegations();

  const open =
    delegations.data?.items.filter((entry) => isDelegationOpen(entry.status)).length ?? 0;

  return (
    <NavLink
      target={{ to: "/delegations" }}
      icon={<ClipboardList aria-hidden="true" className="size-4" />}
      label="Incarichi"
      trailing={open > 0 ? count(open) : null}
    />
  );
}

function GraphLink() {
  return (
    <NavLink
      target={{ to: "/graph" }}
      icon={<GitFork aria-hidden="true" className="size-4" />}
      label="Graph"
    />
  );
}

function ProblemsLink({ count: problems }: { count: number }) {
  return (
    <NavLink
      target={{ to: "/problems" }}
      icon={<TriangleAlert aria-hidden="true" className="size-4" />}
      label="Problems"
      trailing={
        <Badge variant="outline">
          <span className="tabular-nums">
            <span className="sr-only">, </span>
            <span className={problems > 0 ? "text-warning" : "text-muted-foreground"}>
              {formatCount(problems)}
            </span>
          </span>
        </Badge>
      }
    />
  );
}

function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-4 pb-1.5 pt-6 first:pt-1">
      <p className="text-2xs font-medium uppercase tracking-eyebrow text-muted-foreground">
        {children}
      </p>
      {action}
    </div>
  );
}

const PLACEHOLDER_ROWS = ["a", "b", "c", "d"] as const;

/** Rows with the size of the entries that are still loading, so a section never shows only its title. */
function NavPlaceholder({ rows }: { rows: 2 | 4 }) {
  return (
    <div aria-hidden="true" data-nav-placeholder className="flex flex-col">
      {PLACEHOLDER_ROWS.slice(0, rows).map((row) => (
        <span key={row} className="flex min-h-13 items-center px-4 desk:min-h-10">
          <span className="widget-shimmer h-4 w-full rounded-full" />
        </span>
      ))}
    </div>
  );
}

function SpacesSection() {
  const { dashboards, pending } = useDashboards();
  const pathname = useLocation({ select: (location) => location.pathname });

  return (
    <>
      <SectionTitle
        action={
          <NewDashboardDialog
            trigger={
              <button
                type="button"
                aria-label="New space"
                className="flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-raised-strong hover:text-foreground"
              >
                <Plus className="size-3.5" />
              </button>
            }
          />
        }
      >
        Spaces
      </SectionTitle>
      {pending && dashboards.length === 0 && <NavPlaceholder rows={2} />}
      {dashboards.map((dashboard, index) => {
        const home = index === 0;

        return (
          <Link
            key={dashboard.path}
            to={home ? "/" : "/d/$name"}
            params={home ? {} : { name: dashboard.name }}
            className={rowClass}
            aria-current={
              (home && pathname === "/") || pathname === `/d/${dashboard.name}` ? "page" : undefined
            }
          >
            {((home && pathname === "/") || pathname === `/d/${dashboard.name}`) && <ActivePill />}
            <VaultIcon name={dashboard.meta.icon} className="size-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 truncate">{dashboard.meta.title}</span>
          </Link>
        );
      })}
    </>
  );
}

function WorkspaceSection() {
  return (
    <>
      <SectionTitle>Workspace</SectionTitle>
      <TasksLink />
      <IssuesLink />
      <DelegationsLink />
      <NavLink
        target={{ to: "/today" }}
        icon={<CalendarClock aria-hidden="true" className="size-4" />}
        label="Today"
      />
      <GraphLink />
    </>
  );
}

function CollectionsSection({ meta, loading }: { meta?: Meta; loading: boolean }) {
  return (
    <>
      <SectionTitle>Collections</SectionTitle>
      {meta ? (
        <>
          <CollectionLinks meta={meta} />
          <NavLink
            target={{ to: "/documents" }}
            icon={<FileText aria-hidden="true" className="size-4" />}
            label="Documents"
          />
          <NotesLink count={meta.notesCount} />
        </>
      ) : (
        loading && <NavPlaceholder rows={4} />
      )}
    </>
  );
}

const SECTIONS = ["dashboards", "workspace", "collections"] as const;
const SectionSchema = z.enum(SECTIONS);

export function LeftNav({ meta, loading = false }: { meta?: Meta; loading?: boolean }) {
  const search = useSearchDialog();
  const { theme } = useTheme();

  const order = [
    ...(theme.sidebar ?? []).flatMap((name) => {
      const section = SectionSchema.safeParse(name);

      return section.success ? [section.data] : [];
    }),
    ...SECTIONS,
  ].filter((name, index, all) => all.indexOf(name) === index);

  return (
    <aside className="app-sidebar flex min-h-0 w-60 shrink-0 flex-col p-3">
      <Brand className="mb-4 px-3 pt-2" subtitle={meta?.vaultName} />
      <button
        type="button"
        onClick={search.open}
        className="sidebar-search mx-1 mb-2 flex h-10 items-center gap-2.5 rounded-full px-3.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <Search className="size-4" />
        <span className="min-w-0 flex-1 truncate text-left">Search or jump…</span>
        <kbd className="kbd">⌘K</kbd>
      </button>
      <div className="min-h-0 flex-1">
        <ScrollArea>
          <nav aria-label="Main navigation" className="isolate pb-8">
            {order.map((section) =>
              section === "dashboards" ? (
                <SpacesSection key={section} />
              ) : section === "workspace" ? (
                <WorkspaceSection key={section} />
              ) : (
                <CollectionsSection key={section} meta={meta} loading={loading} />
              ),
            )}
          </nav>
        </ScrollArea>
      </div>
      <div className="mt-2 flex flex-col gap-0.5 border-t pt-2">
        {meta && <ProblemsLink count={meta.problemCount} />}
        <NavLink
          target={{ to: "/access" }}
          icon={<KeyRound aria-hidden="true" className="size-4" />}
          label="MCP access"
        />
        <NavLink
          target={{ to: "/customize" }}
          icon={<Paintbrush aria-hidden="true" className="size-4" />}
          label="Customize"
          trailing={<kbd className="kbd">⌘,</kbd>}
        />
        <UserMenu />
      </div>
    </aside>
  );
}

export function BottomTabs() {
  return (
    <nav data-shell-tabs aria-label="Bottom tabs" className="shell-dock flex shrink-0 desk:hidden">
      {[
        { to: "/", label: "Home", Icon: Sparkles },
        { to: "/tasks", label: "Tasks", Icon: ListChecks },
        { to: "/browse", label: "Browse", Icon: LayoutGrid },
      ].map(({ to, label, Icon }) => (
        <Link
          key={to}
          to={to}
          activeOptions={{ exact: true }}
          activeProps={{ "aria-current": "page" }}
          className="relative isolate flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-full text-xs font-medium text-subtle-foreground transition-colors aria-[current=page]:text-primary"
        >
          {({ isActive }: { isActive: boolean }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId="dock-active"
                  aria-hidden="true"
                  className="absolute inset-0 -z-10 rounded-full bg-primary-soft"
                />
              )}
              <Icon aria-hidden="true" className="size-5" />
              {label}
            </>
          )}
        </Link>
      ))}
    </nav>
  );
}
