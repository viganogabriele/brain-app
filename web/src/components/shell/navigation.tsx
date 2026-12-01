import { ScrollArea } from "../ui/scroll-area.tsx";
import type { Collection, Meta } from "@brain/shared";
import { Link, useLocation } from "@tanstack/react-router";
import {
  CalendarClock,
  FileText,
  GitFork,
  LayoutGrid,
  ListChecks,
  MessageSquare,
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
import { useChatDock } from "../../lib/chat-dock.tsx";
import { formatCount } from "../../lib/format.ts";
import { useSearchDialog } from "../../lib/search-dialog.tsx";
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
  "nav-row relative flex min-h-13 items-center gap-3 rounded-full px-4 text-sm text-subtle-foreground transition-colors hover:text-foreground aria-[current=page]:text-foreground md:min-h-10";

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
  | { to: "/tasks" | "/today" | "/graph" | "/notes" | "/problems" | "/customize" }
  | { to: "/c/$name"; params: { name: string } };

function NavLink({
  target,
  exact,
  icon,
  label,
  trailing,
  ariaLabel,
}: {
  target: NavTarget;
  exact?: boolean;
  icon: ReactNode;
  label: ReactNode;
  trailing?: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <Link
      {...target}
      aria-label={ariaLabel}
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
  <span className="text-xs tabular-nums text-muted-foreground">{formatCount(value)}</span>
);

export function CollectionLinks({ meta }: { meta: Meta }) {
  return (
    <>
      {meta.collections
        .filter((collection) => !collection.doneField)
        .map((collection) => (
          <NavLink
            key={collection.name}
            target={{ to: "/c/$name", params: { name: collection.name } }}
            ariaLabel={`${collection.label} ${formatCount(collection.count)}`}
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
      ariaLabel={`Notes ${formatCount(notes)}`}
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
      ariaLabel={`Problems ${formatCount(problems)}`}
      icon={<TriangleAlert aria-hidden="true" className="size-4" />}
      label="Problems"
      trailing={
        <Badge variant="outline">
          <span className="tabular-nums">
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

function SpacesSection() {
  const { dashboards } = useDashboards();
  const pathname = useLocation({ select: (location) => location.pathname });

  return (
    <>
      <SectionTitle
        action={
          <NewDashboardDialog
            trigger={
              <button
                type="button"
                aria-label="New dashboard"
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
  const chat = useChatDock();

  return (
    <>
      <SectionTitle>Workspace</SectionTitle>
      <TasksLink />
      <NavLink
        target={{ to: "/today" }}
        icon={<CalendarClock aria-hidden="true" className="size-4" />}
        label="Today"
      />
      <GraphLink />
      <button type="button" className={rowClass} onClick={chat.toggle} aria-pressed={chat.isOpen}>
        <MessageSquare aria-hidden="true" className="size-4" />
        <span className="min-w-0 flex-1 truncate text-left">Chat</span>
        <kbd className="kbd">⌘J</kbd>
      </button>
    </>
  );
}

function CollectionsSection({ meta }: { meta?: Meta }) {
  return (
    <>
      <SectionTitle>Collections</SectionTitle>
      {meta && (
        <>
          <CollectionLinks meta={meta} />
          <NotesLink count={meta.notesCount} />
        </>
      )}
    </>
  );
}

const SECTIONS = ["dashboards", "workspace", "collections"] as const;
const SectionSchema = z.enum(SECTIONS);

export function LeftNav({ meta }: { meta?: Meta }) {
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
        <span className="flex-1 text-left">Search or jump…</span>
        <kbd className="kbd">⌘K</kbd>
      </button>
      <div className="min-h-0 flex-1">
        <ScrollArea>
          <nav aria-label="Main navigation" className="isolate pb-2">
            {order.map((section) =>
              section === "dashboards" ? (
                <SpacesSection key={section} />
              ) : section === "workspace" ? (
                <WorkspaceSection key={section} />
              ) : (
                <CollectionsSection key={section} meta={meta} />
              ),
            )}
          </nav>
        </ScrollArea>
      </div>
      <div className="mt-2 flex flex-col gap-0.5 border-t pt-2">
        {meta && <ProblemsLink count={meta.problemCount} />}
        <NavLink
          target={{ to: "/customize" }}
          icon={<Paintbrush aria-hidden="true" className="size-4" />}
          label="Customize"
          trailing={<kbd className="kbd">⌘,</kbd>}
        />
      </div>
    </aside>
  );
}

export function BrowseNav({ meta }: { meta?: Meta }) {
  return (
    <div className="mx-auto max-w-xl space-y-2 p-4">
      <h1 className="font-display text-3xl font-medium tracking-tight">Browse</h1>
      <nav aria-label="Browse" className="isolate">
        <SpacesSection />
        <SectionTitle>Workspace</SectionTitle>
        <TasksLink />
        <NavLink
          target={{ to: "/today" }}
          icon={<CalendarClock aria-hidden="true" className="size-4" />}
          label="Today"
        />
        <GraphLink />
        <SectionTitle>Collections</SectionTitle>
        {meta && <CollectionLinks meta={meta} />}
        {meta && <NotesLink count={meta.notesCount} />}
        <div className="my-2 border-t" />
        {meta && <ProblemsLink count={meta.problemCount} />}
        <NavLink
          target={{ to: "/customize" }}
          icon={<Paintbrush aria-hidden="true" className="size-4" />}
          label="Customize"
        />
      </nav>
    </div>
  );
}

export function BottomTabs() {
  return (
    <nav data-shell-tabs aria-label="Bottom tabs" className="shell-dock flex shrink-0 md:hidden">
      {[
        { to: "/", label: "Home", Icon: Sparkles },
        { to: "/chat", label: "Chat", Icon: MessageSquare },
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
