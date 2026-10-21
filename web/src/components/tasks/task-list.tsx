import type { AppTask } from "@brain/shared";
import { CalendarDays, Flag } from "lucide-react";
import { useUpdateTask } from "../../lib/tasks.ts";
import { Checkbox } from "../ui/checkbox.tsx";
import { TaskDialog } from "./task-dialog.tsx";

function TaskRow({ task, today }: { task: AppTask; today: string }) {
  const update = useUpdateTask();

  return (
    <li data-task-row className="flex min-w-0 items-center gap-4 p-4" aria-busy={update.isPending}>
      <label className="flex min-h-11 min-w-6 cursor-pointer items-center">
        <Checkbox
          aria-label={`Complete: ${task.title}`}
          checked={task.done}
          disabled={update.isPending}
          onCheckedChange={(done) =>
            update.mutate({ id: task.id, version: task.version, done: done === true })
          }
        />
      </label>
      <div className="min-w-0 flex-1">
        <p
          className={
            task.done
              ? "break-words font-medium text-muted-foreground line-through"
              : "break-words font-medium"
          }
        >
          {task.title}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          {task.due && (
            <span
              className={
                !task.done && task.due < today
                  ? "inline-flex items-center gap-1.5 text-warning"
                  : "inline-flex items-center gap-1.5"
              }
            >
              <CalendarDays className="size-3.5" aria-hidden="true" />
              <time dateTime={task.due}>
                {new Intl.DateTimeFormat("en-GB", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "UTC",
                }).format(new Date(`${task.due}T12:00:00Z`))}
              </time>
              {!task.done && task.due < today && " · Overdue"}
            </span>
          )}
          {task.priority !== "normal" && (
            <span className="inline-flex items-center gap-1.5">
              <Flag className="size-3.5" aria-hidden="true" />
              {task.priority === "high" ? "High priority" : "Low priority"}
            </span>
          )}
          {task.notes && <span className="line-clamp-1 max-w-sm">{task.notes}</span>}
        </div>
      </div>
      <TaskDialog task={task} />
    </li>
  );
}

export function TaskList({ tasks, today }: { tasks: AppTask[]; today: string }) {
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} today={today} />
      ))}
    </ul>
  );
}
