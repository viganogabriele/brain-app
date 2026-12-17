import {
  IssueConvertToTaskResultSchema,
  ProjectIssueSchema,
  type IssueConvertToTaskInput,
  type IssueCreateInput,
  type IssueRemoveInput,
  type IssueUpdateInput,
  type ProjectIssue,
} from "@brain/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";

import { ApiRequestError } from "./api.ts";
import { usePrivateMode } from "./private-mode.tsx";
import { useApiClient } from "./queries.ts";

const ISSUES_FRESH_MS = 5000;
const ISSUE_WRITES = ["issues-write"] as const;

export const issuesKey = (isPrivate = false) => ["issues", { private: isPrivate }] as const;

export function useIssues(projectPath?: string) {
  const api = useApiClient();
  const { isPrivate } = usePrivateMode();

  return useQuery({
    queryKey: issuesKey(isPrivate),
    queryFn: () => api.get("issues", ProjectIssueSchema.array()),
    select: projectPath
      ? (items) => items.filter((issue) => issue.projectPath === projectPath)
      : undefined,
    staleTime: ISSUES_FRESH_MS,
  });
}

function upsertIssue(items: ProjectIssue[] | undefined, next: ProjectIssue): ProjectIssue[] {
  if (!items) return [next];
  const exists = items.some((entry) => entry.id === next.id);

  const merged = exists
    ? items.map((entry) => (entry.id === next.id ? next : entry))
    : [next, ...items];

  return merged.toSorted(
    (left, right) =>
      Number(left.archived) - Number(right.archived) ||
      right.createdAt.localeCompare(left.createdAt) ||
      left.id.localeCompare(right.id),
  );
}

export function useCreateIssue() {
  const api = useApiClient();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useMutation({
    mutationKey: ISSUE_WRITES,
    mutationFn: (input: IssueCreateInput) => api.post("issues", input, ProjectIssueSchema),
    onSuccess: (created) => {
      client.setQueryData<ProjectIssue[]>(issuesKey(isPrivate), (items) =>
        upsertIssue(items, created),
      );
      void client.invalidateQueries({ queryKey: ["issues"] });
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });
}

export function useUpdateIssue() {
  const api = useApiClient();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useMutation({
    mutationKey: ISSUE_WRITES,
    mutationFn: ({ id, ...input }: IssueUpdateInput & { id: string }) =>
      api.post(`issues/${encodeURIComponent(id)}`, input, ProjectIssueSchema),
    onSuccess: (updated) => {
      client.setQueryData<ProjectIssue[]>(issuesKey(isPrivate), (items) =>
        upsertIssue(items, updated),
      );
      void client.invalidateQueries({ queryKey: ["issues"] });
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.status === 409) {
        toast.error("Issue changed elsewhere — refreshed to the latest version.");
        void client.invalidateQueries({ queryKey: ["issues"] });

        return;
      }

      toast.error(error.message);
    },
  });
}

export function useRemoveIssue() {
  const api = useApiClient();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useMutation({
    mutationKey: ISSUE_WRITES,
    mutationFn: ({ id, ...input }: IssueRemoveInput & { id: string }) =>
      api.post(
        `issues/${encodeURIComponent(id)}/remove`,
        input,
        z.object({ removed: z.boolean() }),
      ),
    onSuccess: (_result, variables) => {
      client.setQueryData<ProjectIssue[]>(issuesKey(isPrivate), (items) =>
        items ? items.filter((entry) => entry.id !== variables.id) : items,
      );
      void client.invalidateQueries({ queryKey: ["issues"] });
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.status === 409) {
        toast.error("Issue changed elsewhere — refreshed to the latest version.");
        void client.invalidateQueries({ queryKey: ["issues"] });

        return;
      }

      toast.error(error.message);
    },
  });
}

export function useConvertIssueToTask() {
  const api = useApiClient();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useMutation({
    mutationKey: ISSUE_WRITES,
    mutationFn: ({ id, ...input }: IssueConvertToTaskInput & { id: string }) =>
      api.post(
        `issues/${encodeURIComponent(id)}/convert-to-task`,
        input,
        IssueConvertToTaskResultSchema,
      ),
    onSuccess: ({ issue }) => {
      client.setQueryData<ProjectIssue[]>(issuesKey(isPrivate), (items) =>
        upsertIssue(items, issue),
      );
      void client.invalidateQueries({ queryKey: ["issues"] });
      void client.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.status === 409) {
        toast.error("Issue changed elsewhere — refreshed to the latest version.");
        void client.invalidateQueries({ queryKey: ["issues"] });

        return;
      }

      toast.error(error.message);
    },
  });
}
