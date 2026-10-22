import "./tasks.css";
import type { AppTask } from "@brain/shared";
import { CalendarDays, Flag } from "lucide-react";
import { useUpdateTask } from "../../lib/tasks.ts";
import { Checkbox } from "../ui/checkbox.tsx";
import { SectionLabel } from "../ui/section-label.tsx";
import { TaskDialog } from "./task-dialog.tsx";

function TaskRow({ task, today }: { task: AppTask; today: string }) {
  const update = useUpdateTask();
  const overdue = !task.done && !!task.due && task.due < today;
  const dueToday = !task.done && task.due === today;

  return (
    <li data-task-row className="list-row" aria-busy={update.isPending}>
      <label className="flex min-h-11 min-w-6 shrink-0 cursor-pointer items-center">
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
          data-task-row-title
          className={task.done ? "font-medium text-muted-foreground line-through" : "font-medium"}
          title={task.title}
        >
          {task.title}
        </p>
        <div data-task-row-details>
          {task.due && (
            <span
              data-task-date-chip
              data-state={
                overdue ? "overdue" : dueToday ? "today" : task.done ? "done" : "upcoming"
              }
            >
              <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
              <time dateTime={task.due}>
                {new Intl.DateTimeFormat("en-GB", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "UTC",
                }).format(new Date(`${task.due}T12:00:00Z`))}
              </time>
              {overdue && " · Overdue"}
            </span>
          )}
          {task.priority !== "normal" && (
            <span className="inline-flex items-center gap-1.5">
              <Flag className="size-3.5 shrink-0" aria-hidden="true" />
              {task.priority === "high" ? "High priority" : "Low priority"}
            </span>
          )}
          {task.notes && <span data-task-row-notes>{task.notes}</span>}
        </div>
      </div>
      <TaskDialog task={task} />
    </li>
  );
}

export function TaskList({
  tasks,
  today,
  grouped = false,
}: {
  tasks: AppTask[];
  today: string;
  grouped?: boolean;
}) {
  if (!grouped)
    return (
      <ul data-task-rows>
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} today={today} />
        ))}
      </ul>
    );

  const groups = [
    { label: "Overdue", tasks: tasks.filter((task) => !task.done && task.due && task.due < today) },
    { label: "Today", tasks: tasks.filter((task) => !task.done && task.due === today) },
    {
      label: "Upcoming",
      tasks: tasks.filter((task) => !task.done && task.due && task.due > today),
    },
    { label: "No due date", tasks: tasks.filter((task) => !task.done && !task.due) },
    { label: "Completed", tasks: tasks.filter((task) => task.done) },
  ].filter((group) => group.tasks.length);

  return (
    <div data-task-groups>
      {groups.map((group, index) => (
        <div key={group.label} data-task-group data-overdue={group.label === "Overdue"}>
          <div data-task-group-heading>
            <SectionLabel index={index + 1}>
              <span className="sr-only">Task group</span>
            </SectionLabel>
            <h3>{group.label}</h3>
            <span data-task-group-count>{group.tasks.length}</span>
          </div>
          <ul data-task-rows>
            {group.tasks.map((task) => (
              <TaskRow key={task.id} task={task} today={today} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
