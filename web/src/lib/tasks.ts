import { AppTaskSchema, type TaskInput, type TaskUpdate } from "@brain/shared";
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
