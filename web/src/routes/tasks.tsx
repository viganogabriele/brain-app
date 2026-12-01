import { ScrollArea } from "../components/ui/scroll-area.tsx";
import { z } from "zod";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { taskBucket } from "@brain/shared";
import { ListChecks, Inbox, Search } from "lucide-react";
import { PageHeader } from "../components/ui/page-header.tsx";
import { Card, CardHeader, CardContent } from "../components/ui/card.tsx";
import { SectionLabel } from "../components/ui/section-label.tsx";
import { IconBadge } from "../components/ui/icon-badge.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Input } from "../components/ui/input.tsx";
import { Button } from "../components/ui/button.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { TaskDialog } from "../components/tasks/task-dialog.tsx";
import { TaskList } from "../components/tasks/task-list.tsx";
import { TaskQuickAdd } from "../components/tasks/quick-add.tsx";
import { NextUp } from "../components/tasks/next-up.tsx";
import { typing } from "../components/shell/shortcuts.tsx";
import { useMeta } from "../lib/queries.ts";
import { ListDialog, RemoveList } from "../components/tasks/list-dialog.tsx";
import { useTasks, useTaskLists } from "../lib/tasks.ts";

export const Route = createFileRoute("/tasks")({
  component: TasksPage,
  validateSearch: z.object({ list: z.string().optional() }),
});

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
  const [status, setStatus] = useState("open");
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

  const inScope = all.filter(
    (task) => scope === "all" || (scope === "inbox" ? task.listId === null : task.listId === scope),
  );

  const open = inScope.filter((task) => !task.done);
  const overdue = open.filter((task) => taskBucket(task, today) === "overdue").length;
  const dueToday = open.filter((task) => taskBucket(task, today) === "today").length;

  const tasks = all.filter(
    (task) =>
      (scope === "all" || (scope === "inbox" ? task.listId === null : task.listId === scope)) &&
      (status === "all" || task.done === (status === "completed")) &&
      `${task.title} ${task.notes}`.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div data-tasks-page className="page-content">
      <div data-tasks-intro>
        <SectionLabel>Make room for what matters</SectionLabel>
        <PageHeader
          title="Tasks"
          count={all.filter((task) => !task.done).length}
          description={
            overdue || dueToday ? (
              <span data-tasks-summary>
                {overdue > 0 && <span data-tone="overdue">{overdue} overdue</span>}
                {dueToday > 0 && <span data-tone="today">{dueToday} due today</span>}
                <span>{open.length} open</span>
              </span>
            ) : (
              <>
                Your next actions, <span className="text-foreground">one at a time.</span>
              </>
            )
          }
        >
          <TaskDialog defaultListId={defaultListId} />
        </PageHeader>
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <div className="min-w-0">
          <ScrollArea horizontal variant="notes">
            <nav data-tasks-list-bar aria-label="Task lists">
              {[
                { id: "all", name: "All tasks" },
                { id: "inbox", name: "Inbox" },
                ...(lists.data ?? []),
              ].map((list) => (
                <button
                  type="button"
                  key={list.id}
                  aria-current={scope === list.id ? "page" : undefined}
                  data-tasks-list-pill
                  onClick={() => select(list.id)}
                >
                  {list.id === "inbox" ? (
                    <Inbox className="size-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ListChecks className="size-4 shrink-0" aria-hidden="true" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{list.name}</span>
                  <span data-tasks-list-pill-count>
                    {
                      all.filter(
                        (task) =>
                          !task.done &&
                          (list.id === "all" ||
                            (list.id === "inbox" ? task.listId === null : task.listId === list.id)),
                      ).length
                    }
                  </span>
                </button>
              ))}
              <ListDialog onSaved={select} />
              <ReadState
                pending={lists.isPending}
                error={lists.error}
                retry={() => void lists.refetch()}
              />
            </nav>
          </ScrollArea>
        </div>
        <section className="min-w-0" aria-label="Tasks in selected list">
          <Card>
            <CardHeader>
              <div data-tasks-board-heading>
                <div data-tasks-board-title>
                  <IconBadge icon={scope === "inbox" ? Inbox : ListChecks} tone="muted" />
                  <h2>{selectedList?.name ?? (scope === "inbox" ? "Inbox" : "All tasks")}</h2>
                </div>
                {selectedList && (
                  <div className="flex flex-wrap items-center gap-2">
                    <ListDialog list={selectedList} onSaved={select} />
                    <RemoveList list={selectedList} onRemoved={() => select("inbox")} />
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                <TaskQuickAdd
                  defaultListId={defaultListId}
                  inputRef={quickAdd}
                  shortcut="N"
                  placeholder={
                    selectedList
                      ? `Add to ${selectedList.name}… e.g. “Call Anna tomorrow !high”`
                      : "Add a task… e.g. “Call Anna tomorrow 3pm !high #work”"
                  }
                />
                {status !== "completed" && !search && open.length > 1 && (
                  <NextUp tasks={open} today={today} />
                )}
                <div data-tasks-board-toolbar>
                  <div data-task-status aria-label="Task status">
                    {["open", "completed", "all"].map((value) => (
                      <Button
                        key={value}
                        variant={status === value ? "secondary" : "ghost"}
                        aria-pressed={status === value}
                        onClick={() => setStatus(value)}
                      >
                        {value.charAt(0).toUpperCase() + value.slice(1)}
                        {value !== "all" && (
                          <span data-task-status-count aria-hidden="true">
                            {value === "open" ? open.length : inScope.length - open.length}
                          </span>
                        )}
                      </Button>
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
                {tasks.length ? (
                  <TaskList
                    tasks={tasks}
                    today={today}
                    grouped
                    showList={scope === "all"}
                    collapseCompleted={status === "all"}
                  />
                ) : (
                  !query.isPending &&
                  !query.isError && (
                    <EmptyState
                      icon={search ? Search : ListChecks}
                      title={
                        search
                          ? "No matching tasks."
                          : status === "completed"
                            ? "No completed tasks yet."
                            : "You’re all caught up."
                      }
                      description={
                        !search && status !== "completed"
                          ? "Add a task whenever something needs your attention."
                          : undefined
                      }
                      action={
                        !search && status !== "completed" ? (
                          <TaskDialog defaultListId={defaultListId} />
                        ) : undefined
                      }
                    />
                  )
                )}
              </div>
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}
