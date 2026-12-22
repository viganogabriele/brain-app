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
  MessageSquareQuote,
  MoreHorizontal,
  Pencil,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  isPendingTask,
  taskRowKey,
  useTaskActions,
  useTaskLists,
  useTasks,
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
import { dueText, PRIORITY_LABEL, rescheduleChoices, shareState, shortDay } from "./task-format.ts";
import { ShareDialog } from "./share-dialog.tsx";
import { TaskLinks } from "./task-links.tsx";
import { TaskNotes } from "./task-notes.tsx";

const EASE = [0.22, 1, 0.36, 1] as const;

/** How long the tick shows before a completed task leaves its group. */
const COMPLETE_DELAY = 480;

type Actions = ReturnType<typeof useTaskActions>;

/** What the list was asked to open for one of its tasks. The list holds the one dialog, not the rows. */
interface Opened {
  id: string;
  /** Null once closed: the task stays known while the dialog animates away. */
  dialog: "edit" | "share" | null;
}

interface RowContext {
  today: string;
  lists: TaskListEntry[];
  showList: boolean;
  /** The page the list is shown on: rows do not repeat a link to it. */
  page?: string;
  open: (opened: Opened) => void;
}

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

function ShareChip({ task, onOpen }: { task: AppTask; onOpen: () => void }) {
  if (!task.share) return null;
  const state = shareState(task);

  return (
    <button
      type="button"
      data-task-share-chip
      data-tone={state.tone}
      data-tip={state.label}
      aria-label={`Shared. ${state.label}: ${task.title}`}
      onClick={onOpen}
    >
      <Users aria-hidden="true" />
      {task.share.person || "Shared"}
      {state.tone === "active" && " · in progress"}
      {state.tone === "expired" && " · link expired"}
    </button>
  );
}

function TaskRow({ task, context }: { task: AppTask; context: RowContext }) {
  const { today, lists, showList, page } = context;
  const actions = useTaskActions();
  const reduce = useReducedMotion();
  const [completing, setCompleting] = useState(false);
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

  const edit = () => context.open({ id: task.id, dialog: "edit" });
  const share = () => context.open({ id: task.id, dialog: "share" });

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
            data-tip={task.title}
            disabled={pending}
            onClick={edit}
          >
            {task.title}
          </button>
          <div data-task-row-details>
            {task.due && (
              <span
                data-task-date-chip
                data-state={task.done ? "done" : bucket}
                data-tip={new Intl.DateTimeFormat("en-GB", {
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
            <ShareChip task={task} onOpen={share} />
            <TaskLinks paths={task.attachments} except={page} />
            {task.notes.trim() && <TaskNotes text={task.notes} />}
          </div>
          {task.share?.note && (
            <p data-task-guest-note>
              <MessageSquareQuote aria-hidden="true" />
              <span>{task.share.note}</span>
            </p>
          )}
        </div>
        {!pending && (
          <div data-task-row-actions>
            {!task.done && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    data-task-action
                    data-wide-only
                    aria-label={`Reschedule: ${task.title}`}
                    data-tip="Reschedule"
                  >
                    <CalendarClock aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>Reschedule</DropdownMenuLabel>
                  <RescheduleItems task={task} today={today} actions={actions} onPick={edit} />
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <button
              type="button"
              data-task-action
              data-wide-only
              aria-label={`Share: ${task.title}`}
              data-tip="Share with a friend"
              onClick={share}
            >
              <Share2 aria-hidden="true" />
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-task-action
                  aria-label={`Task actions: ${task.title}`}
                  data-tip="More"
                >
                  <MoreHorizontal aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={edit}>
                  <Pencil aria-hidden="true" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={share}>
                  <Share2 aria-hidden="true" />
                  Share with a friend
                </DropdownMenuItem>
                {!task.done && (
                  <>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <CalendarClock aria-hidden="true" />
                        Reschedule
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        <RescheduleItems
                          task={task}
                          today={today}
                          actions={actions}
                          onPick={edit}
                        />
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <Flag aria-hidden="true" />
                        Priority
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {(["high", "normal", "low"] as const).map((priority) => (
                          <DropdownMenuItem
                            key={priority}
                            disabled={task.priority === priority}
                            onSelect={() => actions.setPriority(task, priority)}
                          >
                            <Flag aria-hidden="true" />
                            {PRIORITY_LABEL[priority]}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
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
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(task)}>
                  <Trash2 aria-hidden="true" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    </motion.li>
  );
}

function Rows({ tasks, context }: { tasks: AppTask[]; context: RowContext }) {
  return (
    <ul data-task-rows>
      <AnimatePresence initial={false}>
        {tasks.map((task) => (
          <TaskRow key={taskRowKey(task)} task={task} context={context} />
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** How many completed tasks show before "Show more". */
const COMPLETED_STEP = 5;

function CompletedGroup({
  tasks,
  context,
  collapsible,
}: {
  tasks: AppTask[];
  context: RowContext;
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
          <Rows tasks={visible} context={context} />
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

/** Reads the task from every task, so it stays open when an edit moves the task out of this list. */
function RowDialogs({ opened, close }: { opened: Opened | null; close: () => void }) {
  const task = useTasks().data?.find((entry) => entry.id === opened?.id);

  if (!task) return null;

  return (
    <Fragment key={task.id}>
      <TaskDialog
        task={task}
        open={opened?.dialog === "edit"}
        onOpenChange={(open) => !open && close()}
        trigger={false}
      />
      <ShareDialog task={task} open={opened?.dialog === "share"} onClose={close} />
    </Fragment>
  );
}

export function TaskList({
  tasks,
  today,
  grouped = false,
  showList = false,
  collapseCompleted = false,
  page,
}: {
  tasks: AppTask[];
  today: string;
  grouped?: boolean;
  /** Name each task's list (when the view mixes lists). */
  showList?: boolean;
  /** Fold the Completed group behind its heading. */
  collapseCompleted?: boolean;
  /** The page this list belongs to; its rows then leave out the link back to it. */
  page?: string;
}) {
  const lists = useTaskLists().data ?? [];
  const actions = useTaskActions();
  const reduce = useReducedMotion();
  const ranked = rankTasks(tasks, today);
  const [opened, setOpened] = useState<Opened | null>(null);
  const context: RowContext = { today, lists, showList, page, open: setOpened };

  const dialogs = (
    <RowDialogs opened={opened} close={() => setOpened(opened && { ...opened, dialog: null })} />
  );

  if (!grouped)
    return (
      <div data-task-list>
        <Rows tasks={ranked} context={context} />
        {dialogs}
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
                <CompletedGroup tasks={entries} context={context} collapsible={collapseCompleted} />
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
                  <Rows tasks={entries} context={context} />
                </>
              )}
            </motion.section>
          );
        })}
      </AnimatePresence>
      {dialogs}
    </div>
  );
}
