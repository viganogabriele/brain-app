import { usePrivateMode } from "../../lib/private-mode.tsx";
import { Disclosure } from "../ui/disclosure.tsx";
import type { Collection, Meta } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  Circle,
  FileText,
  Folder,
  GitFork,
  Home,
  ListChecks,
  MessageSquare,
  Notebook,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";

import { collectionTextClass } from "../../lib/collections.ts";
import { formatCount } from "../../lib/format.ts";
import { Badge } from "../ui/badge.tsx";
import { PrivateSwitch } from "./private-switch.tsx";

const icons = {
  "book-open": BookOpen,
  "file-text": FileText,
  folder: Folder,
  "list-checks": ListChecks,
  notebook: Notebook,
  users: Users,
  circle: Circle,
} satisfies Record<string, LucideIcon>;

function CollectionIcon({ collection }: { collection: Collection }) {
  const Icon = Object.entries(icons).find(([name]) => name === collection.icon)?.[1] ?? Folder;

  return (
    <Icon
      aria-hidden="true"
      className={`size-4 shrink-0 ${collectionTextClass[collection.color]}`}
    />
  );
}

const rowClass =
  "flex min-h-13 items-center gap-2.5 rounded-md px-3 text-sm text-subtle-foreground hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:text-primary md:min-h-11";

export function CollectionLinks({ meta }: { meta: Meta }) {
  return (
    <>
      {meta.collections
        .filter((collection) => !collection.doneField)
        .map((collection) => (
          <Link
            key={collection.name}
            to="/c/$name"
            params={{ name: collection.name }}
            aria-label={`${collection.label} ${formatCount(collection.count)}`}
            className={rowClass}
            activeProps={{ "aria-current": "page" }}
          >
            <CollectionIcon collection={collection} />
            <span className="min-w-0 flex-1 truncate">{collection.label}</span>
            <span className="font-mono text-xs">{formatCount(collection.count)}</span>
          </Link>
        ))}
    </>
  );
}

function NotesLink({ count }: { count: number }) {
  return (
    <Link
      to="/notes"
      aria-label={`Notes ${formatCount(count)}`}
      className={rowClass}
      activeProps={{ "aria-current": "page" }}
    >
      <FileText aria-hidden="true" className="size-4" />
      <span className="flex-1">Notes</span>
      <span className="font-mono text-xs">{formatCount(count)}</span>
    </Link>
  );
}

function TasksLink() {
  return (
    <Link to="/tasks" className={rowClass} activeProps={{ "aria-current": "page" }}>
      <ListChecks aria-hidden="true" className="size-4" />
      Tasks
    </Link>
  );
}

function GraphLink() {
  return (
    <Link to="/graph" className={rowClass} activeProps={{ "aria-current": "page" }}>
      <GitFork aria-hidden="true" className="size-4" />
      Graph
    </Link>
  );
}

function ProblemsLink({ count }: { count: number }) {
  return (
    <Link
      to="/problems"
      aria-label={`Problems ${formatCount(count)}`}
      className={rowClass}
      activeProps={{ "aria-current": "page" }}
    >
      <TriangleAlert aria-hidden="true" className="size-4" />
      <span className="flex-1">Problems</span>
      <Badge variant="outline">
        <span className="font-mono">
          <span className={count > 0 ? "text-warning" : "text-muted-foreground"}>
            {formatCount(count)}
          </span>
        </span>
      </Badge>
    </Link>
  );
}

function VisibilitySettings() {
  const { settingsOpen, setSettingsOpen } = usePrivateMode();

  return (
    <Disclosure title="Visibility settings" open={settingsOpen} onOpenChange={setSettingsOpen}>
      <PrivateSwitch />
    </Disclosure>
  );
}

export function LeftNav({ meta }: { meta?: Meta }) {
  return (
    <aside className="app-sidebar flex h-full w-56 shrink-0 flex-col p-3">
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto">
        <p className="px-3 pb-1 pt-2 text-xs font-medium tracking-wide text-muted-foreground">
          Workspace
        </p>
        <Link
          to="/"
          activeOptions={{ exact: true }}
          className={rowClass}
          activeProps={{ "aria-current": "page" }}
        >
          <Home aria-hidden="true" className="size-4" />
          Today
        </Link>
        <TasksLink />
        <GraphLink />
        <p className="px-3 pb-1 pt-5 text-xs font-medium tracking-wide text-muted-foreground">
          Collections
        </p>
        {meta && (
          <>
            <CollectionLinks meta={meta} />
            <NotesLink count={meta.notesCount} />
            <div className="mx-3 my-3 border-t" />
            <ProblemsLink count={meta.problemCount} />
          </>
        )}
      </nav>
      <div className="border-t pt-2">
        <VisibilitySettings />
      </div>
    </aside>
  );
}

export function BrowseNav({ meta }: { meta?: Meta }) {
  return (
    <div className="mx-auto max-w-xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Browse</h1>
      <nav aria-label="Browse">
        <TasksLink />
        {meta && <CollectionLinks meta={meta} />}
        <div className="my-2 border-t" />
        {meta && <NotesLink count={meta.notesCount} />}
        <GraphLink />
        {meta && <ProblemsLink count={meta.problemCount} />}
      </nav>
      <div className="border-t pt-2">
        <VisibilitySettings />
      </div>
    </div>
  );
}

export function BottomTabs() {
  return (
    <nav
      data-shell-tabs
      aria-label="Bottom tabs"
      className="flex shrink-0 border-t bg-card md:hidden"
    >
      {[
        { to: "/chat", label: "Chat", Icon: MessageSquare },
        { to: "/", label: "Today", Icon: Home },
        { to: "/tasks", label: "Tasks", Icon: ListChecks },
        { to: "/browse", label: "Browse", Icon: Folder },
      ].map(({ to, label, Icon }) => (
        <Link
          key={to}
          to={to}
          activeOptions={{ exact: true }}
          activeProps={{ "aria-current": "page" }}
          className="flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center gap-1 text-xs text-subtle-foreground aria-[current=page]:text-primary"
        >
          <Icon aria-hidden="true" className="size-5" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
