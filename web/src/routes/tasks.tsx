import { ScrollArea } from "../components/ui/scroll-area.tsx";
import { z } from "zod";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ListChecks, Inbox } from "lucide-react";
import { PageHeader } from "../components/ui/page-header.tsx";
import { Input } from "../components/ui/input.tsx";
import { Button } from "../components/ui/button.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { TaskDialog } from "../components/tasks/task-dialog.tsx";
import { TaskList } from "../components/tasks/task-list.tsx";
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

  const tasks = all.filter(
    (task) =>
      (scope === "all" || (scope === "inbox" ? task.listId === null : task.listId === scope)) &&
      (status === "all" || task.done === (status === "completed")) &&
      `${task.title} ${task.notes}`.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="page-content">
      <PageHeader
        title="Tasks"
        icon={<ListChecks aria-hidden="true" className="size-5 text-primary" />}
        count={all.filter((task) => !task.done).length}
      >
        <TaskDialog defaultListId={defaultListId} />
      </PageHeader>
      <div className="task-workspace">
        <div className="min-w-0">
          <ScrollArea horizontal variant="notes">
            <nav className="task-lists" aria-label="Task lists">
              {[
                { id: "all", name: "All tasks" },
                { id: "inbox", name: "Inbox" },
                ...(lists.data ?? []),
              ].map((list) => (
                <button
                  type="button"
                  key={list.id}
                  aria-current={scope === list.id ? "page" : undefined}
                  className="task-list-choice"
                  onClick={() => select(list.id)}
                >
                  {list.id === "inbox" ? (
                    <Inbox className="size-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ListChecks className="size-4 shrink-0" aria-hidden="true" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{list.name}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">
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
        <section className="min-w-0 space-y-5" aria-label="Tasks in selected list">
          <div className="section-heading">
            <h2 className="text-lg font-semibold">
              {selectedList?.name ?? (scope === "inbox" ? "Inbox" : "All tasks")}
            </h2>
            {selectedList && (
              <div className="flex flex-wrap items-center gap-2">
                <ListDialog list={selectedList} onSaved={select} />
                <RemoveList list={selectedList} onRemoved={() => select("inbox")} />
              </div>
            )}
          </div>
          <div className="section-toolbar">
            <div className="segmented-control" aria-label="Task status">
              {["open", "completed", "all"].map((value) => (
                <Button
                  key={value}
                  variant="ghost"
                  aria-pressed={status === value}
                  onClick={() => setStatus(value)}
                >
                  {value.charAt(0).toUpperCase() + value.slice(1)}
                </Button>
              ))}
            </div>
            <div className="w-full max-w-sm">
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
            <TaskList tasks={tasks} today={today} />
          ) : (
            !query.isPending &&
            !query.isError && (
              <div className="empty-state">
                <ListChecks className="mx-auto mb-4 size-6" aria-hidden="true" />
                <p>
                  {search
                    ? "No matching tasks."
                    : status === "completed"
                      ? "No completed tasks yet."
                      : "You’re all caught up."}
                </p>
                <p className="mt-2 mb-5 text-sm">
                  {!search &&
                    status !== "completed" &&
                    "Add a task whenever something needs your attention."}
                </p>
                {!search && status !== "completed" && <TaskDialog defaultListId={defaultListId} />}
              </div>
            )
          )}
        </section>
      </div>
    </div>
  );
}
