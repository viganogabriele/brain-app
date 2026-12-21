import { ScrollArea } from "../components/ui/scroll-area.tsx";
import { z } from "zod";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { taskBucket, type AppTask } from "@brain/shared";
import { CheckCheck, Inbox, ListChecks, Search, Users } from "lucide-react";
import { PageHeader } from "../components/ui/page-header.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Input } from "../components/ui/input.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { TaskList } from "../components/tasks/task-list.tsx";
import { TaskQuickAdd } from "../components/tasks/quick-add.tsx";
import { typing } from "../components/shell/shortcuts.tsx";
import { useMeta } from "../lib/queries.ts";
import { ListDialog, RemoveList } from "../components/tasks/list-dialog.tsx";
import { useTasks, useTaskLists } from "../lib/tasks.ts";

export const Route = createFileRoute("/tasks")({
  component: TasksPage,
  validateSearch: z.object({ list: z.string().optional() }),
});

type Status = "open" | "shared" | "done";

/** Whether a task shows under a list pill; "all" and "inbox" are pills too. */
function inList(task: AppTask, id: string): boolean {
  return id === "all" || (id === "inbox" ? task.listId === null : task.listId === id);
}

function TasksPage() {
  const query = useTasks();
  const lists = useTaskLists();
  const { list: selection = "all" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const selectedList = lists.data?.find((list) => list.id === selection);
  const scope = selectedList?.id ?? (selection === "inbox" ? "inbox" : "all");
  const defaultListId = selectedList?.id ?? null;

  function select(list: string) {
    void navigate({ search: list === "all" ? {} : { list } });
  }

  const meta = useMeta();
  const [status, setStatus] = useState<Status>("open");
  const [search, setSearch] = useState("");
  const today = meta.data?.today ?? new Date().toLocaleDateString("en-CA");
  const all = query.data ?? [];

  const quickAdd = useRef<HTMLInputElement>(null);

  // `n` jumps to the quick add (the global `g n` chord claims the key first when it is pending).
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key !== "n" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.defaultPrevented ||
        typing(event.target)
      )
        return;
      event.preventDefault();
      quickAdd.current?.focus();
    };

    window.addEventListener("keydown", keydown);

    return () => window.removeEventListener("keydown", keydown);
  }, []);

  const inScope = all.filter((task) => inList(task, scope));
  const open = inScope.filter((task) => !task.done);
  const shared = inScope.filter((task) => task.share);
  const overdue = open.filter((task) => taskBucket(task, today) === "overdue").length;
  const dueToday = open.filter((task) => taskBucket(task, today) === "today").length;
  // The Shared view leaves with the last shared task.
  const view = status === "shared" && shared.length === 0 ? "open" : status;
  const needle = search.trim().toLowerCase();

  const byView: Record<Status, AppTask[]> = {
    open,
    shared,
    done: inScope.filter((task) => task.done),
  };

  const tasks = byView[view].filter((task) =>
    `${task.title} ${task.notes} ${task.share?.person ?? ""}`.toLowerCase().includes(needle),
  );

  const summary = [
    ...(overdue ? [`${overdue} overdue`] : []),
    ...(dueToday ? [`${dueToday} due today`] : []),
    open.length ? `${open.length} open` : "Nothing left to do",
  ].join(" · ");

  const views = [
    { id: "open", label: "Open", icon: ListChecks },
    ...(shared.length ? [{ id: "shared", label: "Shared", icon: Users } as const] : []),
    { id: "done", label: "Done", icon: CheckCheck },
  ] as const;

  return (
    <div data-tasks-page className="page-content">
      <PageHeader title="Tasks" description={query.data ? summary : undefined} />
      <TaskQuickAdd
        defaultListId={defaultListId}
        inputRef={quickAdd}
        shortcut="N"
        placeholder={
          selectedList ? `Add to ${selectedList.name}…` : "Add a task… “Call Anna tomorrow !high”"
        }
      />
      <ScrollArea horizontal variant="notes">
        <nav data-tasks-list-bar aria-label="Task lists">
          {[{ id: "all", name: "All" }, { id: "inbox", name: "Inbox" }, ...(lists.data ?? [])].map(
            (list) => (
              <button
                type="button"
                key={list.id}
                aria-current={scope === list.id ? "page" : undefined}
                data-tasks-list-pill
                onClick={() => select(list.id)}
              >
                {list.id === "inbox" && <Inbox className="size-3.5 shrink-0" aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate">{list.name}</span>
                <span data-tasks-list-pill-count>
                  {all.filter((task) => !task.done && inList(task, list.id)).length || null}
                </span>
              </button>
            ),
          )}
          <ListDialog onSaved={select} />
          {selectedList && (
            <div data-tasks-list-tools>
              <ListDialog list={selectedList} onSaved={select} />
              <RemoveList list={selectedList} onRemoved={() => select("inbox")} />
            </div>
          )}
          <ReadState
            pending={lists.isPending}
            error={lists.error}
            retry={() => void lists.refetch()}
          />
        </nav>
      </ScrollArea>
      <section
        data-tasks-board
        aria-label={selectedList?.name ?? (scope === "inbox" ? "Inbox" : "All tasks")}
      >
        <div data-tasks-board-toolbar>
          <div data-segmented role="group" aria-label="Show">
            {views.map(({ id, label, icon: Icon }) => (
              <button
                type="button"
                key={id}
                aria-pressed={view === id}
                onClick={() => setStatus(id)}
              >
                <Icon aria-hidden="true" />
                {label}
                <span>{byView[id].length}</span>
              </button>
            ))}
          </div>
          <div data-tasks-search>
            <Input
              type="search"
              aria-label="Search tasks"
              placeholder="Find a task…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>
        <ReadState
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
        {tasks.length > 0 && (
          <TaskList tasks={tasks} today={today} grouped showList={scope === "all"} />
        )}
        {tasks.length === 0 && query.data && (
          <EmptyState
            icon={needle ? Search : CheckCheck}
            title={
              needle
                ? "No matching tasks."
                : view === "done"
                  ? "No completed tasks yet."
                  : "You’re all caught up."
            }
            description={
              !needle && view === "open"
                ? "Type above to add a task. Share any task with a friend from its row."
                : undefined
            }
          />
        )}
      </section>
    </div>
  );
}
