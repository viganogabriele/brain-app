import {
  ApiErrorSchema,
  ChatModelSchema,
  FileDiffSchema,
  RunSchema,
  SendMessageResultSchema,
  ThreadDetailSchema,
  ThreadSchema,
  WriteResultSchema,
  type Run,
  type SendMessageRequest,
  type Thread,
  type ThreadDetail,
  type UpdateThreadRequest,
} from "@brain/shared";
import { z } from "zod";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";

import { ApiRequestError, createApiClient } from "./api.ts";
import { usePrivateMode } from "./private-mode.tsx";
import { useApiClient } from "./queries.ts";
import { useServerEvents } from "./sse.ts";

const emptyRuns: Run[] = [];

const ChatFetchContext = createContext<typeof fetch | undefined>(undefined);

/** Injects the chat transport, including PATCH, without replacing browser globals. */
export function ChatApiProvider({
  children,
  fetch: fetcher,
}: {
  children: ReactNode;
  fetch: typeof fetch;
}) {
  return createElement(ChatFetchContext.Provider, { value: fetcher }, children);
}

function useChatApi() {
  const standard = useApiClient();
  const fetcher = useContext(ChatFetchContext);
  const { isPrivate } = usePrivateMode();

  const api = useMemo(
    () => (fetcher ? createApiClient({ fetch: fetcher, isPrivate: () => isPrivate }) : standard),
    [fetcher, isPrivate, standard],
  );

  async function patchThread(id: string, body: UpdateThreadRequest) {
    const response = await (fetcher ?? globalThis.fetch)(
      `/api/threads/${encodeURIComponent(id)}${isPrivate ? "?private=1" : ""}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );

    if (!response.ok) {
      const error = ApiErrorSchema.safeParse(await response.json().catch(() => null));
      throw new ApiRequestError(
        response.status,
        error.success ? error.data.error.code : "http_error",
        error.success ? error.data.error.message : "Could not update the thread",
      );
    }

    return ThreadSchema.parse(await response.json());
  }

  return { ...api, patchThread };
}

export const chatKeys = {
  threads: (privateMode: boolean) => ["threads", privateMode] as const,
  thread: (id: string | null, privateMode: boolean) => ["thread", id, privateMode] as const,
  runs: (privateMode: boolean) => ["chat-runs", privateMode] as const,
  selection: ["chat-selection"] as const,
};

export function isRunActive(run: Run) {
  return run.status === "queued" || run.status === "running" || run.status === "landing";
}

function replaceRun(detail: ThreadDetail, run: Run): ThreadDetail {
  const exists = detail.runs.some((entry) => entry.id === run.id);

  return {
    ...detail,
    runs: exists
      ? detail.runs.map((entry) => (entry.id === run.id ? run : entry))
      : [...detail.runs, run],
  };
}

export function useChatEvents() {
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  useServerEvents((event) => {
    if (event.type === "threads") {
      void client.invalidateQueries({ queryKey: ["threads"] });
      void client.invalidateQueries({ queryKey: ["thread"] });

      return;
    }

    if (
      event.type === "tasks" ||
      event.type === "hello" ||
      event.type === "index" ||
      event.type === "sync"
    )
      return;

    const threadId =
      event.type === "message"
        ? event.message.threadId
        : event.type === "run"
          ? event.run.threadId
          : event.threadId;

    const key = chatKeys.thread(threadId, isPrivate);

    if (event.type === "run") {
      client.setQueryData<Run[]>(chatKeys.runs(isPrivate), (runs = []) => [
        ...runs.filter((run) => run.id !== event.run.id),
        event.run,
      ]);
      client.setQueryData<ThreadDetail>(key, (detail) =>
        detail ? replaceRun(detail, event.run) : detail,
      );

      if (!isRunActive(event.run)) {
        void client.invalidateQueries({ queryKey: key });
        void client.invalidateQueries({ queryKey: chatKeys.threads(isPrivate) });
      }

      return;
    }

    client.setQueryData<ThreadDetail>(key, (detail) => {
      if (!detail) return detail;

      if (event.type === "message") {
        const message = event.message;

        return {
          ...detail,
          messages: [
            ...detail.messages.filter(
              (entry) =>
                entry.id !== message.id &&
                !(message.role === "assistant" && entry.id === `stream-${message.runId}`),
            ),
            message,
          ],
        };
      }

      if (
        detail.messages.some(
          (message) =>
            message.role === "assistant" &&
            message.runId === event.runId &&
            message.id !== `stream-${event.runId}`,
        )
      )
        return detail;
      const streamId = `stream-${event.runId}`;

      const stream = detail.messages.find((message) => message.id === streamId) ?? {
        id: streamId,
        threadId,
        role: "assistant",
        text: "",
        attachments: [],
        runId: event.runId,
        tools: [],
        createdAt: new Date().toISOString(),
      };

      const next =
        event.type === "run-text"
          ? { ...stream, text: stream.text + event.text }
          : {
              ...stream,
              tools: [...stream.tools.filter((step) => step.id !== event.step.id), event.step],
            };

      return {
        ...detail,
        messages: [...detail.messages.filter((message) => message.id !== streamId), next],
      };
    });
  });
}

export function useThreads() {
  const api = useChatApi();
  const { isPrivate } = usePrivateMode();

  return useQuery({
    queryKey: chatKeys.threads(isPrivate),
    queryFn: () => api.get("threads", ThreadSchema.array()),
  });
}

export function useThread(id: string | null) {
  const api = useChatApi();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useQuery({
    queryKey: chatKeys.thread(id, isPrivate),
    enabled: id !== null,
    queryFn: async () => {
      const detail = await api.get(`threads/${encodeURIComponent(id ?? "")}`, ThreadDetailSchema);
      const cached = client.getQueryData<ThreadDetail>(chatKeys.thread(id, isPrivate));

      const streams =
        cached?.messages.filter(
          (message) =>
            message.id.startsWith("stream-") &&
            detail.runs.some((run) => run.id === message.runId && isRunActive(run)) &&
            !detail.messages.some(
              (stored) => stored.role === "assistant" && stored.runId === message.runId,
            ),
        ) ?? [];

      return { ...detail, messages: [...detail.messages, ...streams] };
    },
  });
}

export function useLiveRuns() {
  const { isPrivate } = usePrivateMode();

  return (
    useQuery<Run[]>({
      queryKey: chatKeys.runs(isPrivate),
      initialData: [],
      queryFn: skipToken,
      enabled: false,
    }).data ?? emptyRuns
  );
}

export function useCreateThread() {
  const api = useChatApi();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useMutation({
    mutationFn: () => api.post("threads", {}, ThreadSchema),
    onSuccess: (thread) => {
      client.setQueryData(chatKeys.thread(thread.id, isPrivate), {
        thread,
        messages: [],
        runs: [],
      });
      client.setQueryData<Thread[]>(chatKeys.threads(isPrivate), (threads = []) => [
        thread,
        ...threads,
      ]);
    },
  });
}

export function useUpdateThread() {
  const api = useChatApi();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useMutation({
    mutationFn: ({ id, ...body }: UpdateThreadRequest & { id: string }) =>
      api.patchThread(id, body),
    onSuccess: (thread) => {
      client.setQueryData<ThreadDetail>(chatKeys.thread(thread.id, isPrivate), (detail) =>
        detail ? { ...detail, thread } : detail,
      );
      client.setQueryData<Thread[]>(chatKeys.threads(isPrivate), (threads) =>
        threads?.map((entry) => (entry.id === thread.id ? thread : entry)),
      );
    },
  });
}

export function useSendMessage() {
  const api = useChatApi();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useMutation({
    mutationFn: ({ threadId, ...body }: SendMessageRequest & { threadId: string }) =>
      api.post(`threads/${encodeURIComponent(threadId)}/messages`, body, SendMessageResultSchema),
    onSuccess: ({ message, run }) => {
      client.setQueryData<ThreadDetail>(chatKeys.thread(run.threadId, isPrivate), (detail) => {
        if (!detail) return detail;
        const existing = detail.runs.find((entry) => entry.id === run.id);

        return replaceRun(
          {
            ...detail,
            messages: detail.messages.some((entry) => entry.id === message.id)
              ? detail.messages
              : [...detail.messages, message],
          },
          existing ?? run,
        );
      });
      client.setQueryData<Run[]>(chatKeys.runs(isPrivate), (runs = []) =>
        runs.some((entry) => entry.id === run.id) ? runs : [...runs, run],
      );
      void client.invalidateQueries({ queryKey: chatKeys.threads(isPrivate) });
    },
  });
}

export function useRunAction() {
  const api = useChatApi();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "stop" | "approve" | "reject" }) =>
      api.post(`runs/${encodeURIComponent(id)}/${action}`, {}, RunSchema),
    onSuccess: (run) => {
      client.setQueryData<ThreadDetail>(chatKeys.thread(run.threadId, isPrivate), (detail) =>
        detail ? replaceRun(detail, run) : detail,
      );
      client.setQueryData<Run[]>(chatKeys.runs(isPrivate), (runs = []) => [
        ...runs.filter((entry) => entry.id !== run.id),
        run,
      ]);
      void client.invalidateQueries({ queryKey: chatKeys.thread(run.threadId, isPrivate) });
      void client.invalidateQueries({ queryKey: chatKeys.threads(isPrivate) });
    },
  });
}

export function useUndo() {
  const api = useChatApi();
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();

  return useMutation({
    mutationFn: (run: Run) => {
      if (!run.change?.commit) throw new Error("This change has no commit to undo");

      return api.post("ops/undo", { commit: run.change.commit }, WriteResultSchema);
    },
    onSuccess: (result, run) => {
      client.setQueryData<ThreadDetail>(chatKeys.thread(run.threadId, isPrivate), (detail) => {
        if (!detail) return detail;

        return {
          ...detail,
          runs: detail.runs.map((entry) =>
            entry.id === run.id && entry.change
              ? { ...entry, change: { ...entry.change, undoCommit: result.commit } }
              : entry,
          ),
        };
      });
      void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "thread" });
    },
  });
}

export function useRunDiff(id: string, enabled: boolean) {
  const api = useChatApi();
  const { isPrivate } = usePrivateMode();

  return useQuery({
    queryKey: ["run-diff", id, isPrivate],
    enabled,
    queryFn: () => api.get(`runs/${encodeURIComponent(id)}/diff`, FileDiffSchema.array()),
  });
}

export function useChatModels() {
  const api = useChatApi();

  return useQuery({
    queryKey: ["chat-models"],
    queryFn: () => api.get("chat/models", ChatModelSchema.array()),
    staleTime: 60_000,
  });
}

export function useRemoveThread() {
  const api = useChatApi();
  const client = useQueryClient();

  return useMutation({
    mutationFn: (id: string) =>
      api.post(`threads/${encodeURIComponent(id)}/remove`, {}, z.object({ removed: z.boolean() })),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: ["thread", id] });
      void client.invalidateQueries({ queryKey: ["threads"] });

      if (client.getQueryData(chatKeys.selection) === id)
        client.setQueryData(chatKeys.selection, null);
    },
  });
}
