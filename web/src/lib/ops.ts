import {
  WriteResultSchema,
  type CreateItemRequest,
  type DocumentRequest,
  type SetFieldRequest,
  type SetFieldsRequest,
  type UndoRequest,
  type WriteResult,
  type WriteSourceRequest,
} from "@brain/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ApiRequestError } from "./api.ts";
import { useApiClient } from "./queries.ts";

export const CHANGED_ELSEWHERE = "Changed elsewhere — showing the latest version";
export const CANNOT_UNDO = "Cannot undo: a later change touches the same lines";

export const readKeys = new Set([
  "meta",
  "collectionItems",
  "notes",
  "item",
  "today",
  "agenda",
  "graph",
  "link-targets",
  "search",
  "problems",
  "changes",
  "issues",
  "delegations",
  // Commits per day (the activity heatmap): every vault change is a commit.
  "activity",
]);

function useOperation<Request>(operation: string, conflictMessage: string) {
  const api = useApiClient();
  const client = useQueryClient();

  function refetchReads() {
    return client.invalidateQueries({
      predicate: (query) => readKeys.has(String(query.queryKey[0])),
    });
  }

  return useMutation<WriteResult, Error, Request>({
    mutationKey: ["ops", operation],
    mutationFn: (request) => api.post(`ops/${operation}`, request, WriteResultSchema),
    // Returning the refetch keeps the mutation pending until the index shows the result (SPEC §3.2).
    onSuccess: () => refetchReads(),
    onError: (error) => {
      if (error instanceof ApiRequestError && error.status === 409) {
        toast.error(conflictMessage);

        void refetchReads();

        return;
      }

      toast.error(error.message);
    },
  });
}

export function useSetField() {
  return useOperation<SetFieldRequest>("set-field", CHANGED_ELSEWHERE);
}

export function useCreateDocument() {
  return useOperation<DocumentRequest>("create-document", CHANGED_ELSEWHERE);
}

export function useCreateItem() {
  return useOperation<CreateItemRequest>("create-item", CHANGED_ELSEWHERE);
}

export function useWriteSource() {
  return useOperation<WriteSourceRequest>("write-source", CHANGED_ELSEWHERE);
}

export function useUndo() {
  return useOperation<UndoRequest>("undo", CANNOT_UNDO);
}

export function useSetFields() {
  return useOperation<SetFieldsRequest>("set-fields", CHANGED_ELSEWHERE);
}
