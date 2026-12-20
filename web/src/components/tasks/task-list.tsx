import "./tasks.css";
import {
  rankTasks,
  taskBucket,
  TASK_BUCKETS,
  type AppTask,
  type TaskBucket,
  type TaskList as TaskListEntry,
} from "@brain/shared";
import {
  CalendarClock,
  CalendarDays,
  CalendarX2,
  Check,
  ChevronDown,
  Flag,
  FolderInput,
  Inbox,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import {
  isPendingTask,
  nextPriority,
  taskRowKey,
  useTaskActions,
  useTaskLists,
} from "../../lib/tasks.ts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { TaskCheck } from "./task-check.tsx";
import { TaskDialog } from "./task-dialog.tsx";
import { dueText, PRIORITY_LABEL, rescheduleChoices, shortDay } from "./task-format.ts";
import { Attachments } from "../documents.tsx";
import { TaskNotes } from "./task-notes.tsx";

const EASE = [0.22, 1, 0.36, 1] as const;

/** How long the tick shows before a completed task leaves its group. */
const COMPLETE_DELAY = 480;

type Actions = ReturnType<typeof useTaskActions>;

function RescheduleItems({
  task,
  today,
  actions,
  onPick,
}: {
  task: AppTask;
  today: string;
  actions: Actions;
  onPick: () => void;
}) {
  return (
    <>
      {rescheduleChoices(today).map((choice) => (
        <DropdownMenuItem
          key={choice.label}
          disabled={task.due === choice.due}
          onSelect={() => actions.reschedule(task, choice.due, choice.label.toLowerCase())}
        >
          <CalendarDays aria-hidden="true" />
          {choice.label}
          <DropdownMenuShortcut>{shortDay(choice.due)}</DropdownMenuShortcut>
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem onSelect={onPick}>
        <CalendarClock aria-hidden="true" />
        Pick a date…
      </DropdownMenuItem>
      {task.due && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => actions.reschedule(task, null, "no date")}>
            <CalendarX2 aria-hidden="true" />
            Remove date
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}

function MoveItems({
  task,
  lists,
  actions,
}: {
  task: AppTask;
  lists: TaskListEntry[];
  actions: Actions;
}) {
  return [{ id: null, name: "Inbox" }, ...lists].map((list) => (
    <DropdownMenuItem
      key={list.id ?? "inbox"}
      disabled={task.listId === list.id}
      onSelect={() => actions.move(task, list.id, list.name)}
    >
      {list.id ? <ListChecks aria-hidden="true" /> : <Inbox aria-hidden="true" />}
      <span className="min-w-0 flex-1 truncate">{list.name}</span>
      {task.listId === list.id && <Check aria-hidden="true" />}
    </DropdownMenuItem>
  ));
}

function TaskRow({
  task,
  today,
  lists,
  showList,
}: {
  task: AppTask;
  today: string;
  lists: TaskListEntry[];
  showList: boolean;
}) {
  const actions = useTaskActions();
  const reduce = useReducedMotion();
  const [completing, setCompleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const timer = useRef<number | null>(null);
  const pending = isPendingTask(task);
  const bucket = taskBucket(task, today);
  const list = lists.find((entry) => entry.id === task.listId);
  const checked = task.done || completing;
  const latest = useRef({ task, actions });
  latest.current = { task, actions };

  // Leaving mid-animation still completes the task.
  useEffect(
    () => () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        latest.current.actions.toggle(latest.current.task, true);
      }
    },
    [],
  );

  function toggle(done: boolean) {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
      setCompleting(false);

      return;
    }

    if (!done) {
      actions.toggle(task, false);

      return;
    }

    setCompleting(true);
    timer.current = window.setTimeout(
      () => {
        timer.current = null;
        actions.toggle(latest.current.task, true);
        setCompleting(false);
      },
      reduce ? 0 : COMPLETE_DELAY,
    );
  }

  const following = nextPriority(task.priority);

  return (
    <motion.li
      layout="position"
      initial={reduce ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, height: "auto" }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0 } }
          : {
              opacity: 0,
              height: 0,
              x: 12,
              filter: "blur(2px)",
              transition: { duration: 0.32, ease: EASE },
            }
      }
      transition={{ duration: 0.24, ease: EASE }}
      data-task-row
      data-state={completing ? "completing" : task.done ? "done" : "open"}
      data-bucket={bucket}
      data-priority={task.priority}
      aria-busy={pending || undefined}
    >
      <div data-task-row-inner>
        <TaskCheck
          checked={checked}
          label={`Complete: ${task.title}`}
          disabled={pending}
          priority={task.priority}
          onChange={toggle}
        />
        <div data-task-row-main>
          <button
            type="button"
            data-task-row-title
            title={task.title}
            disabled={pending}
            onClick={() => setEditing(true)}
          >
            {task.title}
          </button>
          <div data-task-row-details>
            {task.due && (
              <span
                data-task-date-chip
                data-state={task.done ? "done" : bucket}
                title={new Intl.DateTimeFormat("en-GB", {
                  dateStyle: "full",
                  timeZone: "UTC",
                }).format(new Date(`${task.due}T12:00:00Z`))}
              >
                <CalendarDays aria-hidden="true" />
                <time dateTime={task.due}>{dueText(task.due, today)}</time>
              </span>
            )}
            {task.priority !== "normal" && (
              <span data-task-priority-chip data-priority={task.priority}>
                <Flag aria-hidden="true" />
                {PRIORITY_LABEL[task.priority]}
              </span>
            )}
            {showList && list && (
              <span data-task-list-chip>
                <ListChecks aria-hidden="true" />
                {list.name}
              </span>
            )}
            {task.notes.trim() && <TaskNotes text={task.notes} />}
          </div>
          <Attachments paths={task.attachments} />
        </div>
        {!pending && (
          <div data-task-row-actions>
            <div data-task-row-quick>
              {!task.done && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      data-task-action
                      aria-label={`Reschedule: ${task.title}`}
                      title="Reschedule"
                    >
                      <CalendarClock aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>Reschedule</DropdownMenuLabel>
                    <RescheduleItems
                      task={task}
                      today={today}
                      actions={actions}
                      onPick={() => setEditing(true)}
                    />
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {!task.done && (
                <button
                  type="button"
                  data-task-action
                  data-priority={task.priority}
                  aria-label={`${PRIORITY_LABEL[task.priority]}. Change to ${PRIORITY_LABEL[following].toLowerCase()}: ${task.title}`}
                  title={`${PRIORITY_LABEL[task.priority]} · click for ${following}`}
                  onClick={() => actions.setPriority(task, following)}
                >
                  <Flag aria-hidden="true" />
                </button>
              )}
              {lists.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      data-task-action
                      aria-label={`Move to list: ${task.title}`}
                      title="Move to list"
                    >
                      <FolderInput aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>Move to</DropdownMenuLabel>
                    <MoveItems task={task} lists={lists} actions={actions} />
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <button
                type="button"
                data-task-action
                aria-label={`Edit task: ${task.title}`}
                title="Edit"
                onClick={() => setEditing(true)}
              >
                <Pencil aria-hidden="true" />
              </button>
              <button
                type="button"
                data-task-action
                data-tone="danger"
                aria-label={`Delete task: ${task.title}`}
                title="Delete"
                onClick={() => actions.remove(task)}
              >
                <Trash2 aria-hidden="true" />
              </button>
            </div>
            <div data-task-row-more>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" data-task-action aria-label={`Task actions: ${task.title}`}>
                    <MoreHorizontal aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {!task.done && (
                    <>
                      <DropdownMenuLabel>Reschedule</DropdownMenuLabel>
                      <RescheduleItems
                        task={task}
                        today={today}
                        actions={actions}
                        onPick={() => setEditing(true)}
                      />
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => actions.setPriority(task, following)}>
                        <Flag aria-hidden="true" />
                        Make{" "}
                        {following === "normal"
                          ? "normal priority"
                          : PRIORITY_LABEL[following].toLowerCase()}
                      </DropdownMenuItem>
                    </>
                  )}
                  {lists.length > 0 && (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <FolderInput aria-hidden="true" />
                        Move to
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        <MoveItems task={task} lists={lists} actions={actions} />
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  )}
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <Pencil aria-hidden="true" />
                    Edit
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(task)}>
                    <Trash2 aria-hidden="true" />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        )}
      </div>
      <TaskDialog task={task} open={editing} onOpenChange={setEditing} trigger={false} />
    </motion.li>
  );
}

function Rows({
  tasks,
  today,
  lists,
  showList,
}: {
  tasks: AppTask[];
  today: string;
  lists: TaskListEntry[];
  showList: boolean;
}) {
  return (
    <ul data-task-rows>
      <AnimatePresence initial={false}>
        {tasks.map((task) => (
          <TaskRow
            key={taskRowKey(task)}
            task={task}
            today={today}
            lists={lists}
            showList={showList}
          />
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** How many completed tasks show before "Show more". */
const COMPLETED_STEP = 5;

function CompletedGroup({
  tasks,
  today,
  lists,
  showList,
  collapsible,
}: {
  tasks: AppTask[];
  today: string;
  lists: TaskListEntry[];
  showList: boolean;
  collapsible: boolean;
}) {
  const [open, setOpen] = useState(!collapsible);
  const [shown, setShown] = useState(collapsible ? COMPLETED_STEP : COMPLETED_STEP * 4);
  const visible = tasks.slice(0, shown);

  return (
    <>
      {collapsible ? (
        <button
          type="button"
          data-task-group-heading
          data-task-group-toggle
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <h3>Completed</h3>
          <span data-task-group-count>{tasks.length}</span>
          <ChevronDown data-open={open} aria-hidden="true" />
        </button>
      ) : (
        <div data-task-group-heading>
          <h3>Completed</h3>
          <span data-task-group-count>{tasks.length}</span>
        </div>
      )}
      {open && (
        <>
          <Rows tasks={visible} today={today} lists={lists} showList={showList} />
          {tasks.length > shown && (
            <button
              type="button"
              data-task-show-more
              onClick={() => setShown(shown + COMPLETED_STEP * 4)}
            >
              Show {Math.min(COMPLETED_STEP * 4, tasks.length - shown)} more
            </button>
          )}
        </>
      )}
    </>
  );
}

export function TaskList({
  tasks,
  today,
  grouped = false,
  showList = false,
  collapseCompleted = false,
}: {
  tasks: AppTask[];
  today: string;
  grouped?: boolean;
  /** Name each task's list (when the view mixes lists). */
  showList?: boolean;
  /** Fold the Completed group behind its heading. */
  collapseCompleted?: boolean;
}) {
  const lists = useTaskLists().data ?? [];
  const actions = useTaskActions();
  const reduce = useReducedMotion();
  const ranked = rankTasks(tasks, today);

  if (!grouped)
    return (
      <div data-task-list>
        <Rows tasks={ranked} today={today} lists={lists} showList={showList} />
      </div>
    );

  const groups = new Map<TaskBucket, AppTask[]>();

  for (const task of ranked) {
    const bucket = taskBucket(task, today);
    groups.set(bucket, [...(groups.get(bucket) ?? []), task]);
  }

  const visible = TASK_BUCKETS.filter((bucket) => groups.get(bucket.id)?.length);

  return (
    <div data-task-list data-task-groups>
      <AnimatePresence initial={false}>
        {visible.map((bucket) => {
          const entries = groups.get(bucket.id) ?? [];

          return (
            <motion.section
              key={bucket.id}
              layout="position"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.2 } }}
              transition={{ duration: 0.24, ease: EASE }}
              data-task-group
              data-bucket={bucket.id}
              aria-label={bucket.label}
            >
              {bucket.id === "done" ? (
                <CompletedGroup
                  tasks={entries}
                  today={today}
                  lists={lists}
                  showList={showList}
                  collapsible={collapseCompleted}
                />
              ) : (
                <>
                  <div data-task-group-heading>
                    <h3>{bucket.label}</h3>
                    <span data-task-group-count>{entries.length}</span>
                    {bucket.id === "overdue" && entries.length > 0 && (
                      <button
                        type="button"
                        data-task-group-action
                        onClick={() => actions.rescheduleAll(entries, today, "today")}
                      >
                        Move all to today
                      </button>
                    )}
                  </div>
                  <Rows tasks={entries} today={today} lists={lists} showList={showList} />
                </>
              )}
            </motion.section>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
