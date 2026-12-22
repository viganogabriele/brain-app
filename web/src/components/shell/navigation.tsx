import { UserMenu } from "./user-menu.tsx";
import type { Collection, Meta } from "@brain/shared";
import { Link, useLocation } from "@tanstack/react-router";
import {
  ChevronDown,
  FileText,
  GitFork,
  LayoutGrid,
  ListChecks,
  Lock,
  Plus,
  Search,
  Settings,
  Sparkles,
} from "lucide-react";
import { motion } from "motion/react";
import { z } from "zod";
import type { ReactNode } from "react";

import { collectionDotClass } from "../../lib/collections.ts";
import { useSpaces, type Space } from "../../lib/spaces.ts";
import { CollectionIdentity } from "../collection/collection-identity.tsx";
import { useDashboards, useTheme } from "../../lib/cockpit.tsx";
import { formatCount } from "../../lib/format.ts";
import { usePrefetchPage } from "../../lib/queries.ts";
import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { useStoredFlag } from "../../lib/stored-flag.ts";
import { useTasks } from "../../lib/tasks.ts";
import { VaultIcon } from "../cockpit/vault-icon.tsx";
import { NewDashboardDialog } from "../cockpit/new-dashboard-dialog.tsx";
import { ScrollArea } from "../ui/scroll-area.tsx";
import { Brand } from "./brand.tsx";
import { hubFor } from "./hubs.tsx";
import { useNewTask } from "./new-task.tsx";
import { PrivateRow } from "./private-switch.tsx";
import { SyncIndicator } from "./sync-status.tsx";
import { UpdateControl } from "./update-control.tsx";

const rowClass =
  "nav-row relative flex min-h-11 items-center gap-3 rounded-full px-3.5 text-sm text-subtle-foreground transition-colors hover:text-foreground aria-[current=page]:text-foreground desk:min-h-8.5";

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
  | { to: "/" | "/tasks" | "/graph" | "/notes" | "/customize" }
  | { to: "/c/$name" | "/d/$name"; params: { name: string } };

function NavLink({
  target,
  active,
  icon,
  label,
  trailing,
  nested = false,
}: {
  /** A page inside the entry above it. */
  nested?: boolean;
  target: NavTarget;
  active: boolean;
  icon: ReactNode;
  label: ReactNode;
  trailing?: ReactNode;
}) {
  const prefetchData = usePrefetchPage();

  const prefetch = () => {
    if (target.to === "/c/$name") prefetchData({ to: target.to, params: target.params });
    else prefetchData({ to: target.to });

    // The 3D graph is its own, larger chunk, loaded by the page only once it renders.
    if (target.to === "/graph") void import("../graph/graph-3d.tsx").catch(() => undefined);
  };

  return (
    <Link
      {...target}
      onPointerEnter={prefetch}
      onFocus={prefetch}
      onTouchStart={prefetch}
      className={rowClass}
      data-nested={nested || undefined}
      aria-current={active ? "page" : undefined}
    >
      {active && <ActivePill />}
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </Link>
  );
}

const count = (value: number) => (
  <span className="text-xs tabular-nums text-muted-foreground">
    <span className="sr-only">, </span>
    {formatCount(value)}
  </span>
);

function usePathname(): string {
  return useLocation({ select: (location) => location.pathname });
}

function TasksLink({ active }: { active: boolean }) {
  const open = useTasks().data?.filter((task) => !task.done).length ?? 0;

  return (
    <NavLink
      target={{ to: "/tasks" }}
      active={active}
      icon={<ListChecks aria-hidden="true" className="size-4 shrink-0" />}
      label="Tasks"
      trailing={open > 0 ? count(open) : null}
    />
  );
}

/** What to look at now: the day and what is left to do. Always first. */
function MainSection() {
  const pathname = usePathname();
  const { dashboards } = useDashboards();
  const home = dashboards[0];

  return (
    <>
      <NavLink
        target={{ to: "/" }}
        active={pathname === "/"}
        icon={
          home ? (
            <VaultIcon name={home.meta.icon} className="size-4 shrink-0" />
          ) : (
            <Sparkles aria-hidden="true" className="size-4 shrink-0" />
          )
        }
        label={home?.meta.title ?? "Home"}
      />
      <TasksLink active={hubFor(pathname) === "tasks"} />
    </>
  );
}

/** A titled group that folds away; the choice is remembered on this device. */
function Section({
  id,
  title,
  hint,
  action,
  children,
}: {
  id: string;
  title: string;
  /** What the group holds, in one line. */
  hint: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useStoredFlag(`brain:nav:${id}`, true);

  return (
    <section aria-label={title} className="pt-4">
      <div className="flex min-h-7 items-center justify-between gap-2 pr-2 pl-3.5">
        <button
          type="button"
          aria-expanded={open}
          data-tip={hint}
          onClick={() => setOpen(!open)}
          className="group flex min-w-0 flex-1 items-center gap-1.5 rounded-full text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {title}
          <ChevronDown
            aria-hidden="true"
            className={`size-3 transition-transform ${open ? "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" : "-rotate-90"}`}
          />
        </button>
        {action}
      </div>
      {open && children}
    </section>
  );
}

const PLACEHOLDER_ROWS = ["a", "b", "c", "d"] as const;

/** Rows with the size of the entries that are still loading, so a section never shows only its title. */
function NavPlaceholder({ rows }: { rows: 2 | 4 }) {
  return (
    <div aria-hidden="true" data-nav-placeholder className="flex flex-col">
      {PLACEHOLDER_ROWS.slice(0, rows).map((row) => (
        <span key={row} className="flex min-h-11 items-center px-4 desk:min-h-8.5">
          <span className="widget-shimmer h-3 w-full rounded-full" />
        </span>
      ))}
    </div>
  );
}

/** A collection's count; a lock instead of a zero that privacy alone explains. */
function collectionCount({ count: visible, hiddenCount = 0 }: Collection) {
  if (visible > 0 || hiddenCount === 0) return count(visible);

  return (
    <span className="text-muted-foreground" data-tip={`${formatCount(hiddenCount)} private`}>
      <span className="sr-only">, {formatCount(hiddenCount)} private</span>
      <Lock aria-hidden="true" className="size-3" />
    </span>
  );
}

/** A space, then the collections in it: one subject, one place. */
function SpaceEntry({ space }: { space: Space }) {
  const pathname = decodeURIComponent(usePathname());
  const { dashboard, collections } = space;

  return (
    <>
      <NavLink
        target={{ to: "/d/$name", params: { name: dashboard.name } }}
        active={pathname === `/d/${dashboard.name}`}
        icon={<VaultIcon name={dashboard.meta.icon} className="size-4 shrink-0" />}
        label={dashboard.meta.title}
      />
      {collections.map((collection) => (
        <NavLink
          key={collection.name}
          nested
          target={{ to: "/c/$name", params: { name: collection.name } }}
          active={pathname === `/c/${collection.name}`}
          icon={
            <span
              aria-hidden="true"
              className={`size-1.5 shrink-0 rounded-full ${collectionDotClass[collection.color]}`}
            />
          }
          label={collection.label}
          trailing={collectionCount(collection)}
        />
      ))}
    </>
  );
}

function SpacesSection() {
  const { spaces, pending } = useSpaces();

  return (
    <Section
      id="spaces"
      title="Spaces"
      hint="One space per part of your life: its page and its collections"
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
      {pending && spaces.length === 0 && <NavPlaceholder rows={4} />}
      {spaces.map((space) => (
        <SpaceEntry key={space.dashboard.path} space={space} />
      ))}
    </Section>
  );
}

/** What is not in a space, and the views over the whole vault. */
function VaultSection({ meta, loading }: { meta?: Meta; loading: boolean }) {
  const { loose, pending } = useSpaces();
  const pathname = decodeURIComponent(usePathname());

  return (
    <Section
      id="library"
      title="Whole vault"
      hint="Collections outside your spaces, loose notes and the map of every link"
    >
      {!meta && loading && <NavPlaceholder rows={2} />}
      {!pending &&
        loose.map((collection) => (
          <NavLink
            key={collection.name}
            target={{ to: "/c/$name", params: { name: collection.name } }}
            active={pathname === `/c/${collection.name}`}
            icon={<CollectionIdentity collection={collection} className="size-4" />}
            label={collection.label}
            trailing={collectionCount(collection)}
          />
        ))}
      {meta && (
        <NavLink
          target={{ to: "/notes" }}
          active={hubFor(pathname) === "notes"}
          icon={<FileText aria-hidden="true" className="size-4 shrink-0" />}
          label="Notes"
          trailing={count(meta.notesCount)}
        />
      )}
      <NavLink
        target={{ to: "/graph" }}
        active={pathname === "/graph"}
        icon={<GitFork aria-hidden="true" className="size-4 shrink-0" />}
        label="Graph"
      />
    </Section>
  );
}

// "workspace" is still accepted in `.brain/theme.md`: those pages now live under Tasks, always on top.
const SECTIONS = ["dashboards", "collections"] as const;
const SectionSchema = z.enum(SECTIONS);

export function LeftNav({ meta, loading = false }: { meta?: Meta; loading?: boolean }) {
  const search = useSearchDialog();
  const newTask = useNewTask();
  const { theme } = useTheme();
  const pathname = usePathname();

  const order = [
    ...(theme.sidebar ?? []).flatMap((name) => {
      const section = SectionSchema.safeParse(name);

      return section.success ? [section.data] : [];
    }),
    ...SECTIONS,
  ].filter((name, index, all) => all.indexOf(name) === index);

  return (
    <aside className="app-sidebar flex min-h-0 w-60 shrink-0 flex-col p-3">
      <div className="mb-3 flex items-center justify-between gap-2 pt-1 pl-2">
        <Brand />
      </div>
      <div className="mb-3 flex items-center gap-2">
        <button
          type="button"
          onClick={search.open}
          className="sidebar-search flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-full px-3.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <Search className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left">Search</span>
          <kbd className="kbd" aria-hidden="true">
            ⌘K
          </kbd>
        </button>
        <button
          type="button"
          aria-label="New task"
          data-tip="New task (C)"
          onClick={newTask}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105 active:scale-95"
        >
          <Plus className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <ScrollArea>
          <nav aria-label="Main navigation" className="isolate pb-6">
            <MainSection />
            {order.map((section) =>
              section === "dashboards" ? (
                <SpacesSection key={section} />
              ) : (
                <VaultSection key={section} meta={meta} loading={loading} />
              ),
            )}
          </nav>
        </ScrollArea>
      </div>
      <div className="mt-1 flex flex-col border-t pt-2">
        {meta && (
          <div data-sidebar-status>
            <SyncIndicator sync={meta.sync} />
            <UpdateControl />
          </div>
        )}
        <PrivateRow className={`${rowClass} w-full`} />
        <NavLink
          target={{ to: "/customize" }}
          active={hubFor(pathname) === "settings"}
          icon={<Settings aria-hidden="true" className="size-4 shrink-0" />}
          label="Settings"
          trailing={
            meta && meta.problemCount > 0 ? (
              <span className="text-xs tabular-nums text-warning">
                {formatCount(meta.problemCount)}
                <span className="sr-only"> problems</span>
              </span>
            ) : null
          }
        />
        <UserMenu />
      </div>
    </aside>
  );
}

const TABS = [
  { to: "/", label: "Home", Icon: Sparkles },
  { to: "/tasks", label: "Tasks", Icon: ListChecks },
  { to: "/browse", label: "Browse", Icon: LayoutGrid },
] as const;

export function BottomTabs() {
  const pathname = usePathname();
  const newTask = useNewTask();
  const hub = hubFor(pathname);
  const current = pathname === "/" ? "/" : hub === "tasks" ? "/tasks" : "/browse";

  const tab = ({ to, label, Icon }: (typeof TABS)[number]) => (
    <Link
      key={to}
      to={to}
      aria-current={current === to ? "page" : undefined}
      className="relative isolate flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-full text-xs font-medium text-subtle-foreground transition-colors aria-[current=page]:text-primary"
    >
      {current === to && (
        <motion.span
          layoutId="dock-active"
          aria-hidden="true"
          className="absolute inset-0 -z-10 rounded-full bg-primary-soft"
        />
      )}
      <Icon aria-hidden="true" className="size-5" />
      {label}
    </Link>
  );

  return (
    <nav data-shell-tabs aria-label="Bottom tabs" className="shell-dock flex shrink-0 desk:hidden">
      {TABS.map(tab)}
      <button
        type="button"
        aria-label="New task"
        onClick={newTask}
        className="flex size-13 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-95"
      >
        <Plus aria-hidden="true" />
      </button>
    </nav>
  );
}
