import "./tasks.css";
import type { ItemDetail } from "@brain/shared";
import { useTasks } from "../../lib/tasks.ts";
import { TaskQuickAdd } from "./quick-add.tsx";
import { TaskList } from "./task-list.tsx";

/**
 * The tasks linked to a page, with a field that adds one already linked to it. They are ordinary
 * tasks: the same ones as on the Tasks page, with the same actions and the same way to share them.
 */
export function ItemTasks({ item, today }: { item: ItemDetail; today: string }) {
  const tasks = useTasks().data?.filter((task) => task.attachments?.includes(item.path)) ?? [];
  const open = tasks.filter((task) => !task.done).length;

  return (
    <section aria-label="Tasks" data-item-tasks>
      <h2>
        Tasks
        {open > 0 && <span>{open}</span>}
      </h2>
      <TaskQuickAdd
        label={`Add a task for ${item.title}`}
        placeholder="Add a task here…"
        attachments={[item.path]}
      />
      {tasks.length > 0 && <TaskList tasks={tasks} today={today} showList page={item.path} />}
    </section>
  );
}
