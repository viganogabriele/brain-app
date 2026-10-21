import { z } from "zod";
import {
  AppTaskSchema,
  TaskListSchema,
  type TaskListInput,
  type TaskInput,
  type TaskUpdate,
} from "@brain/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useApiClient } from "./queries.ts";

export function useTasks() {
  const api = useApiClient();

  return useQuery({
    queryKey: ["tasks"],
    queryFn: () => api.get("tasks", AppTaskSchema.array()),
    staleTime: 0,
  });
}

export function useCreateTask() {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation({
    mutationFn: (input: TaskInput) => api.post("tasks", input, AppTaskSchema),
    onSuccess: () => client.invalidateQueries({ queryKey: ["tasks"] }),
    onError: (error) => toast.error(error.message),
  });
}

export function useUpdateTask() {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...input }: TaskUpdate & { id: string }) =>
      api.post(`tasks/${encodeURIComponent(id)}`, input, AppTaskSchema),
    onSuccess: () => client.invalidateQueries({ queryKey: ["tasks"] }),
    onError: (error) => {
      toast.error(error.message);
      void client.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useTaskLists() {
  const api = useApiClient();

  return useQuery({
    queryKey: ["tasks", "lists"],
    queryFn: () => api.get("task-lists", TaskListSchema.array()),
    staleTime: 0,
  });
}

export function useSaveTaskList() {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...input }: TaskListInput & { id?: string }) =>
      api.post(id ? `task-lists/${encodeURIComponent(id)}` : "task-lists", input, TaskListSchema),
    onSuccess: () => client.invalidateQueries({ queryKey: ["tasks"] }),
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
    onSuccess: () => client.invalidateQueries({ queryKey: ["tasks"] }),
  });
}

export function useRemoveTask() {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post(
        `tasks/${encodeURIComponent(id)}/remove`,
        { version },
        z.object({ removed: z.boolean() }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["tasks"] }),
  });
}
