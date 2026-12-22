import { z } from "zod";
import {
  AppTaskSchema,
  TaskListSchema,
  TaskShareResultSchema,
  type AppTask,
  type TaskListInput,
  type TaskInput,
  type TaskPriority,
  type TaskShareInput,
  type TaskUpdate,
} from "@brain/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { useApiClient } from "./queries.ts";

const TASKS = ["tasks"] as const;
const TASKS_FRESH_MS = 5000;

/** Task writes share a key (the SSE refresh waits for them) and a scope (they run in order). */
const writes = { mutationKey: TASKS, scope: { id: "tasks" } } as const;

/**
 * Tasks deleted in the UI but not yet on the server (the toast still offers Undo). Fetches leave them
 * out, so a refresh in between does not bring them back.
 */
const pendingRemoval = new Set<string>();

let optimisticId = 0;

/** Created task id → the placeholder id its row was first rendered under. */
const rowKeys = new Map<string, string>();

/**
 * A stable React key for a task row. The row of a freshly created task keeps its placeholder's key,
 * so it is updated in place instead of the placeholder leaving and a second row entering.
 */
export function taskRowKey(task: Pick<AppTask, "id">): string {
  return rowKeys.get(task.id) ?? task.id;
}

export function isPendingTask(task: Pick<AppTask, "id">): boolean {
  return task.id.startsWith("optimistic-");
}

function setTasks(client: QueryClient, update: (tasks: AppTask[]) => AppTask[]) {
  client.setQueryData<AppTask[]>(TASKS, (tasks) => (tasks ? update(tasks) : tasks));
}

function latest(client: QueryClient, id: string): AppTask | undefined {
  return client.getQueryData<AppTask[]>(TASKS)?.find((task) => task.id === id);
}

/** Refetches once the last queued task write settles, so optimistic state is never overwritten. */
function settle(client: QueryClient) {
  if (client.isMutating({ mutationKey: TASKS }) <= 1)
    void client.invalidateQueries({ queryKey: TASKS });
}

export function useTasks() {
  const api = useApiClient();

  return useQuery({
    queryKey: TASKS,
    queryFn: async () =>
      (await api.get("tasks", AppTaskSchema.array())).filter(
        (task) => !pendingRemoval.has(task.id),
      ),
    // Fresh for a few seconds: the sidebar and the page mount it moments apart and share one request;
    // SSE `tasks` events refresh it whenever the list changes.
    staleTime: TASKS_FRESH_MS,
  });
}

export function useCreateTask() {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation({
    ...writes,
    mutationFn: (input: TaskInput) => api.post("tasks", input, AppTaskSchema),
    onMutate: async (input) => {
      await client.cancelQueries({ queryKey: TASKS, exact: true });
      optimisticId += 1;
      const now = new Date().toISOString();

      const placeholder: AppTask = {
        ...input,
        id: `optimistic-${optimisticId}`,
        done: false,
        version: 0,
        createdAt: now,
        updatedAt: now,
        sourcePath: null,
      };

      setTasks(client, (tasks) => [placeholder, ...tasks]);

      return { placeholder: placeholder.id };
    },
    onSuccess: (task, _input, context) =>
      setTasks(client, (tasks) => {
        if (!tasks.some((entry) => entry.id === context.placeholder)) {
          return tasks.some((entry) => entry.id === task.id) ? tasks : [task, ...tasks];
        }

        rowKeys.set(task.id, context.placeholder);

        // A refetch can land before this response and already hold the created task: it is dropped
        // here so the placeholder's row takes its place, rather than the task being listed twice.
        return tasks
          .filter((entry) => entry.id !== task.id)
          .map((entry) => (entry.id === context.placeholder ? task : entry));
      }),
    onError: (error, _input, context) => {
      if (context)
        setTasks(client, (tasks) => tasks.filter((entry) => entry.id !== context.placeholder));
      toast.error(error.message);
    },
    onSettled: () => settle(client),
  });
}

export function useUpdateTask() {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation({
    ...writes,
    mutationFn: ({ id, ...input }: TaskUpdate & { id: string }) =>
      api.post(`tasks/${encodeURIComponent(id)}`, input, AppTaskSchema),
    onMutate: async ({ id, version: _version, ...patch }) => {
      await client.cancelQueries({ queryKey: TASKS, exact: true });
      const previous = latest(client, id);

      // The server bumps the version on every write; predicting it lets a second change queue up
      // behind the first without a conflict.
      setTasks(client, (tasks) =>
        tasks.map((task) =>
          task.id === id
            ? { ...task, ...patch, version: task.version + 1, updatedAt: new Date().toISOString() }
            : task,
        ),
      );

      return { previous };
    },
    onSuccess: (task) =>
      setTasks(client, (tasks) => tasks.map((entry) => (entry.id === task.id ? task : entry))),
    onError: (error, _input, context) => {
      const previous = context?.previous;

      if (previous)
        setTasks(client, (tasks) =>
          tasks.map((entry) => (entry.id === previous.id ? previous : entry)),
        );
      toast.error(error.message);
    },
    onSettled: () => settle(client),
  });
}

/** Shares one task through a private link, or stops. Sharing a shared task again returns its link. */
export function useTaskShare() {
  const api = useApiClient();
  const client = useQueryClient();

  const replace = (task: AppTask) =>
    setTasks(client, (tasks) => tasks.map((entry) => (entry.id === task.id ? task : entry)));

  const share = useMutation({
    mutationKey: TASKS,
    mutationFn: ({ id, ...input }: TaskShareInput & { id: string }) =>
      api.post(`tasks/${encodeURIComponent(id)}/share`, input, TaskShareResultSchema),
    onSuccess: ({ task }) => replace(task),
    onError: (error) => toast.error(error.message),
    onSettled: () => settle(client),
  });

  const unshare = useMutation({
    mutationKey: TASKS,
    mutationFn: (id: string) =>
      api.post(`tasks/${encodeURIComponent(id)}/unshare`, {}, AppTaskSchema),
    onSuccess: (task) => {
      replace(task);
      toast("The link no longer works");
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => settle(client),
  });

  return { share, unshare };
}

export function useTaskLists() {
  const api = useApiClient();

  return useQuery({
    queryKey: ["tasks", "lists"],
    queryFn: () => api.get("task-lists", TaskListSchema.array()),
    staleTime: TASKS_FRESH_MS,
  });
}

export function useSaveTaskList() {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...input }: TaskListInput & { id?: string }) =>
      api.post(id ? `task-lists/${encodeURIComponent(id)}` : "task-lists", input, TaskListSchema),
    onSuccess: () => client.invalidateQueries({ queryKey: TASKS }),
  });
}

export function useRemoveTaskList() {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation({
    mutationFn: (id: string) =>
      api.post(
        `task-lists/${encodeURIComponent(id)}/remove`,
        {},
        z.object({ removed: z.boolean() }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: TASKS }),
  });
}

const PRIORITY_CYCLE: Record<TaskPriority, TaskPriority> = {
  normal: "high",
  high: "low",
  low: "normal",
};

export function nextPriority(priority: TaskPriority): TaskPriority {
  return PRIORITY_CYCLE[priority];
}

/** How long a toast offers Undo. */
const UNDO_MS = 6000;

function quote(title: string): string {
  return `“${title.length > 48 ? `${title.slice(0, 47)}…` : title}”`;
}

/**
 * The quick actions on a task row: optimistic writes that always read the freshest version from the
 * cache, with an Undo toast where a change could surprise (completing, moving, rescheduling, deleting).
 */
export function useTaskActions() {
  const api = useApiClient();
  const client = useQueryClient();
  const { mutate } = useUpdateTask();

  const patch = useCallback(
    (task: AppTask, change: Omit<TaskUpdate, "version">) => {
      const current = latest(client, task.id) ?? task;

      if (isPendingTask(current)) return;
      mutate({ ...change, id: current.id, version: current.version });
    },
    [client, mutate],
  );

  const undoable = useCallback(
    (task: AppTask, change: Omit<TaskUpdate, "version">, message: string) => {
      const before = latest(client, task.id) ?? task;

      // Undo puts back exactly the fields this change touched.
      const revert: Omit<TaskUpdate, "version"> = {};

      if (change.title !== undefined) revert.title = before.title;

      if (change.notes !== undefined) revert.notes = before.notes;

      if (change.due !== undefined) revert.due = before.due;

      if (change.priority !== undefined) revert.priority = before.priority;

      if (change.done !== undefined) revert.done = before.done;

      if (change.listId !== undefined) revert.listId = before.listId;

      patch(task, change);
      toast(message, {
        id: `task-${task.id}`,
        duration: UNDO_MS,
        action: { label: "Undo", onClick: () => patch(task, revert) },
      });
    },
    [client, patch],
  );

  return useMemo(
    () => ({
      toggle: (task: AppTask, done: boolean) =>
        done
          ? undoable(task, { done: true }, `Completed ${quote(task.title)}`)
          : patch(task, { done: false }),
      reschedule: (task: AppTask, due: string | null, label: string) =>
        undoable(
          task,
          { due },
          due ? `${quote(task.title)} moved to ${label}` : `Cleared the date`,
        ),
      rescheduleAll: (tasks: AppTask[], due: string, label: string) => {
        const before = tasks.map((task) => latest(client, task.id) ?? task);

        for (const task of before) patch(task, { due });
        toast(`Moved ${before.length === 1 ? "1 task" : `${before.length} tasks`} to ${label}`, {
          duration: UNDO_MS,
          action: {
            label: "Undo",
            onClick: () => {
              for (const task of before) patch(task, { due: task.due });
            },
          },
        });
      },
      setPriority: (task: AppTask, priority: TaskPriority) => patch(task, { priority }),
      move: (task: AppTask, listId: string | null, label: string) =>
        undoable(task, { listId }, `Moved to ${label}`),
      remove: (task: AppTask) => {
        const current = latest(client, task.id) ?? task;

        if (isPendingTask(current)) return;
        let settled = false;

        pendingRemoval.add(current.id);
        setTasks(client, (tasks) => tasks.filter((entry) => entry.id !== current.id));

        const commit = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(fallback);
          api
            .post(
              `tasks/${encodeURIComponent(current.id)}/remove`,
              { version: latest(client, current.id)?.version ?? current.version },
              z.object({ removed: z.boolean() }),
            )
            .catch((error) =>
              toast.error(error instanceof Error ? error.message : "Could not delete the task"),
            )
            .finally(() => {
              pendingRemoval.delete(current.id);
              void client.invalidateQueries({ queryKey: TASKS });
            });
        };

        // The toast closing commits the delete; the timer covers a toast that never shows.
        const fallback = window.setTimeout(commit, UNDO_MS * 3);

        toast(`Deleted ${quote(current.title)}`, {
          id: `task-${current.id}`,
          duration: UNDO_MS,
          onAutoClose: commit,
          onDismiss: commit,
          action: {
            label: "Undo",
            onClick: () => {
              if (settled) return;
              settled = true;
              window.clearTimeout(fallback);
              pendingRemoval.delete(current.id);
              setTasks(client, (tasks) =>
                tasks.some((entry) => entry.id === current.id) ? tasks : [...tasks, current],
              );
            },
          },
        });
      },
    }),
    [api, client, patch, undoable],
  );
}
