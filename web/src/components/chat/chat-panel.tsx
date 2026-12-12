import { DESKTOP_SHELL } from "../../lib/viewport.ts";
import "./chat.css";
import { ScrollArea } from "../ui/scroll-area.tsx";
import { X } from "lucide-react";
import { Input } from "../ui/input.tsx";
import { ConversationActions } from "./conversation-actions.tsx";
import { createLinkResolver, type Message, type Run, type ModelChoice } from "@brain/shared";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useChatDock } from "../../lib/chat-dock.tsx";
import {
  chatKeys,
  isRunActive,
  useChatModels,
  useCreateThread,
  useLiveRuns,
  useSendMessage,
  useThread,
  useThreads,
  useUpdateThread,
} from "../../lib/chat.ts";
import { useGraph, useMeta } from "../../lib/queries.ts";
import { ChatWelcome } from "./chat-welcome.tsx";
import { Markdown } from "../markdown/markdown.tsx";
import { ChatButton } from "./chat-button.tsx";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet.tsx";
import { Composer } from "./composer.tsx";
import { ChangeCard, RunStatus, ToolTrace } from "./run-card.tsx";

const emptyRuns: Run[] = [];
const emptyMessages: Message[] = [];

function relativeTime(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60_000));

  if (minutes < 1) return "just now";

  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);

  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

function RunDetails({ run }: { run: Run }) {
  return (
    <>
      <RunStatus run={run} />
      <ChangeCard run={run} />
    </>
  );
}

const MessageRow = memo(function MessageRow({
  message,
  run,
  resolve,
}: {
  message: Message;
  run?: Run;
  resolve: (target: string) => { path: string; title: string } | null;
}) {
  return message.role === "user" ? (
    <article aria-label="Your message" data-chat-user-message>
      <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>
      {message.attachments.length > 0 && (
        <p className="break-all font-mono text-xs text-subtle-foreground">
          {message.attachments.join(", ")}
        </p>
      )}
    </article>
  ) : (
    <article
      aria-label="Assistant message"
      data-chat-assistant-message
      aria-live={message.id.startsWith("stream-") ? "polite" : "off"}
    >
      <Markdown text={message.text} resolve={resolve} links="chip" />
      <ToolTrace steps={message.tools} />
      {run && <RunDetails run={run} />}
    </article>
  );
});

export function ChatPanel({ headerActions }: { headerActions?: ReactNode }) {
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const dock = useChatDock();
  const threads = useThreads();
  const models = useChatModels();
  const [threadSearch, setThreadSearch] = useState("");
  const liveRuns = useLiveRuns();

  const selection = useQuery<string | null>({
    queryKey: chatKeys.selection,
    initialData: null,
    queryFn: skipToken,
    enabled: false,
  });

  const chatRoute = location.pathname === "/chat";

  const selectedId = chatRoute
    ? (new URLSearchParams(location.searchStr).get("thread") ?? selection.data ?? null)
    : (selection.data ?? null);

  const detail = useThread(selectedId);
  const graph = useGraph();
  const meta = useMeta();
  const disabled = meta.data?.agent.enabled === false;
  const create = useCreateThread();
  const send = useSendMessage();
  const update = useUpdateThread();
  const [listOpen, setListOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [phone, setPhone] = useState(() => !(window.matchMedia?.(DESKTOP_SHELL).matches ?? true));

  const end = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const runs = detail.data?.runs ?? emptyRuns;
  const messages = detail.data?.messages ?? emptyMessages;
  const active = runs.find(isRunActive);
  const model = detail.data?.thread.model ?? "default";
  const pending = create.isPending || send.isPending || update.isPending;

  useEffect(() => {
    const media = window.matchMedia?.(DESKTOP_SHELL);
    const change = () => setPhone(!media.matches);
    media?.addEventListener("change", change);

    return () => media?.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    if (!chatRoute) return;
    client.setQueryData(chatKeys.selection, selectedId);

    if (selectedId && !new URLSearchParams(location.searchStr).has("thread")) {
      const params = new URLSearchParams(location.searchStr);
      params.set("thread", selectedId);
      void navigate({ href: `/chat?${params}`, replace: true });
    }
  }, [chatRoute, client, selectedId, location.searchStr, navigate]);

  const itemPath = location.pathname.startsWith("/items/")
    ? decodePath(location.pathname.slice(7))
    : null;

  const dockRef = useRef(dock);
  dockRef.current = dock;
  useEffect(() => {
    const current = dockRef.current;

    if (itemPath && !current.attachments.includes(itemPath))
      current.setAttachments([...current.attachments, itemPath]);
  }, [itemPath]);

  useEffect(() => {
    if (atBottom.current) end.current?.scrollIntoView?.({ block: "nearest" });
  }, [messages, runs]);

  async function select(id: string | null) {
    client.setQueryData(chatKeys.selection, id);
    setListOpen(false);

    if (chatRoute) {
      const params = new URLSearchParams(location.searchStr);

      if (id) params.set("thread", id);
      else params.delete("thread");
      await navigate({ href: `/chat${params.size ? `?${params}` : ""}`, replace: true });
    }
  }

  async function submit() {
    if (!dock.draft.trim() || pending || active) return;
    const text = dock.draft;
    const attachments = [...dock.attachments];
    setError(null);

    try {
      let id = selectedId;

      if (!id) {
        const thread = await create.mutateAsync();
        id = thread.id;
        await select(id);
      }

      await send.mutateAsync({ threadId: id, text, attachments, model });
      const current = dockRef.current;

      if (current.draft === text) current.setDraft("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send message");
    }
  }

  async function changeModel(next: ModelChoice) {
    setError(null);

    try {
      const id = selectedId ?? (await create.mutateAsync()).id;

      if (!selectedId) await select(id);
      await update.mutateAsync({ id, model: next });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change model");
    }
  }

  const resolveNode = useMemo(
    () => createLinkResolver(graph.data?.nodes ?? [], (node) => node.id),
    [graph.data],
  );

  const resolve = useCallback(
    (target: string) => {
      const node = resolveNode(target);

      return node ? { path: node.id, title: node.title } : null;
    },
    [resolveNode],
  );

  async function newThread() {
    setError(null);

    try {
      const thread = await create.mutateAsync();
      await select(thread.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a thread");
    }
  }

  const threadList = (
    <div className="space-y-2">
      <ChatButton
        layout="full"
        disabled={pending}
        onClick={() => {
          void newThread();
        }}
      >
        New thread
      </ChatButton>
      {threads.isPending && <p role="status">Loading threads…</p>}
      {threads.isError && (
        <p role="alert">
          {threads.error.message}
          <ChatButton
            onClick={() => {
              void threads.refetch();
            }}
          >
            Retry threads
          </ChatButton>
        </p>
      )}
      <Input
        type="search"
        aria-label="Search conversations"
        placeholder="Search conversations…"
        value={threadSearch}
        onChange={(event) => setThreadSearch(event.target.value)}
      />
      <ScrollArea variant="list">
        <ul aria-label="Recent threads">
          {threads.data
            ?.filter((thread) => thread.title.toLowerCase().includes(threadSearch.toLowerCase()))
            .map((thread) => (
              <li key={thread.id} className="flex min-w-0 items-center gap-2">
                <div className="min-w-0 flex-1">
                  <ChatButton
                    aria-current={selectedId === thread.id ? "true" : undefined}
                    layout="row"
                    onClick={() => {
                      void select(thread.id);
                    }}
                  >
                    <span className="truncate">{thread.title || "New chat"}</span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      {(liveRuns.some((run) => run.threadId === thread.id && isRunActive(run)) ||
                        (thread.id === selectedId && active)) && (
                        <span aria-label="Run active" className="size-2 rounded-full bg-primary" />
                      )}
                      <time dateTime={thread.updatedAt}>{relativeTime(thread.updatedAt)}</time>
                    </span>
                  </ChatButton>
                </div>
                <ConversationActions
                  thread={thread}
                  blocked={
                    liveRuns.some((run) => run.threadId === thread.id && isRunActive(run)) ||
                    (thread.id === selectedId &&
                      Boolean(active || runs.some((run) => run.status === "needs_review")))
                  }
                  onDeleted={async () => {
                    if (thread.id === selectedId) await select(null);
                  }}
                />
              </li>
            ))}
        </ul>
      </ScrollArea>
    </div>
  );

  return (
    <section aria-label="Chat" data-chat-panel data-chat-route={chatRoute ? "" : undefined}>
      <header data-chat-header>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-medium tracking-tight">
            {detail.data?.thread.title || "New conversation"}
          </h1>
          <p className="truncate text-xs text-muted-foreground">
            Private · messages and diffs may include all vault content
          </p>
        </div>
        <div className="flex items-center gap-1">
          {detail.data && (
            <ConversationActions
              thread={detail.data.thread}
              blocked={Boolean(active || runs.some((run) => run.status === "needs_review"))}
              onDeleted={() => select(null)}
            />
          )}
          <ChatButton aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>
            Threads
          </ChatButton>
          {headerActions}
        </div>
      </header>
      {phone ? (
        <Sheet open={listOpen} onOpenChange={setListOpen}>
          <SheetContent side="bottom" showCloseButton={false}>
            <div className="space-y-3 p-4">
              <SheetTitle>Threads</SheetTitle>
              <div className="sr-only">
                <SheetDescription>Conversations</SheetDescription>
              </div>
              {threadList}
              <SheetClose asChild>
                <ChatButton>Close</ChatButton>
              </SheetClose>
            </div>
          </SheetContent>
        </Sheet>
      ) : (
        listOpen && threadList
      )}
      <div
        className="min-h-0 flex-1"
        onScrollCapture={(event) => {
          const target = event.target;

          if (target instanceof HTMLElement && target.dataset.slot === "scroll-area-viewport")
            atBottom.current = target.scrollHeight - target.clientHeight - target.scrollTop < 80;
        }}
      >
        <ScrollArea>
          <div data-chat-column>
            {(selectedId
              ? detail.data && messages.length === 0 && runs.length === 0
              : messages.length === 0) && <ChatWelcome />}
            {selectedId && detail.isPending && <p role="status">Loading conversation…</p>}
            {detail.isError && (
              <p role="alert">
                {detail.error.message}
                <ChatButton
                  onClick={() => {
                    void detail.refetch();
                  }}
                >
                  Retry conversation
                </ChatButton>
              </p>
            )}
            {messages.map((message) => (
              <MessageRow
                key={message.id}
                message={message}
                run={runs.find((run) => run.id === message.runId)}
                resolve={resolve}
              />
            ))}
            {runs.flatMap((run) =>
              messages.some((message) => message.role === "assistant" && message.runId === run.id)
                ? []
                : [<RunDetails key={run.id} run={run} />],
            )}
            <div ref={end} />
          </div>
        </ScrollArea>
      </div>
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 text-sm text-destructive"
        >
          <span>{error}</span>
          <ChatButton
            variant="ghost"
            size="icon-sm"
            aria-label="Dismiss message error"
            onClick={() => setError(null)}
          >
            <X aria-hidden="true" />
          </ChatButton>
        </div>
      )}
      <Composer
        model={model}
        active={active}
        pending={disabled || pending || Boolean(selectedId && !detail.data)}
        onSend={() => {
          void submit();
        }}
        modelOptions={models.data?.map((choice) => ({
          value: choice.value,
          label: choice.label,
          group: choice.provider === "codex" ? "OpenAI" : "Claude",
        }))}
        onModel={(choice) => {
          void changeModel(choice);
        }}
        visible={chatRoute || dock.isOpen}
      />
    </section>
  );
}

function decodePath(path: string) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
