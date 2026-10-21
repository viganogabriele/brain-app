import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ListChecks } from "lucide-react";
import { PageHeader } from "../components/ui/page-header.tsx";
import { Input } from "../components/ui/input.tsx";
import { Button } from "../components/ui/button.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { TaskDialog } from "../components/tasks/task-dialog.tsx";
import { TaskList } from "../components/tasks/task-list.tsx";
import { useMeta } from "../lib/queries.ts";
import { useTasks } from "../lib/tasks.ts";

export const Route = createFileRoute("/tasks")({ component: TasksPage });

function TasksPage() {
  const query = useTasks();
  const meta = useMeta();
  const [status, setStatus] = useState("open");
  const [search, setSearch] = useState("");
  const today = meta.data?.today ?? new Date().toLocaleDateString("en-CA");
  const all = query.data ?? [];

  const tasks = all.filter(
    (task) =>
      (status === "all" || task.done === (status === "completed")) &&
      `${task.title} ${task.notes}`.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="page-content">
      <PageHeader
        title="Tasks"
        description="Keep your next actions in one place."
        icon={<ListChecks aria-hidden="true" className="size-5 text-primary" />}
        count={all.filter((task) => !task.done).length}
      >
        <TaskDialog />
      </PageHeader>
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
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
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
            {!search && status !== "completed" && <TaskDialog />}
          </div>
        )
      )}
    </div>
  );
}
