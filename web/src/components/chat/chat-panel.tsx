import { linkKey, type Message, type Run } from "@brain/shared";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";

import { useChatDock } from "../../lib/chat-dock.tsx";
import {
  chatKeys,
  isRunActive,
  useChatEvents,
  useCreateThread,
  useLiveRuns,
  useSendMessage,
  useThread,
  useThreads,
  useUpdateThread,
} from "../../lib/chat.ts";
import { useGraph } from "../../lib/queries.ts";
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

export function ChatPanel() {
  useChatEvents();
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const dock = useChatDock();
  const threads = useThreads();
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
  const create = useCreateThread();
  const send = useSendMessage();
  const update = useUpdateThread();
  const [listOpen, setListOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [phone, setPhone] = useState(
    () => !(window.matchMedia?.("(min-width: 768px)").matches ?? true),
  );

  const end = useRef<HTMLDivElement>(null);

  const runs = detail.data?.runs ?? emptyRuns;
  const messages = detail.data?.messages ?? emptyMessages;
  const active = runs.find(isRunActive);
  const model = detail.data?.thread.model ?? "default";
  const pending = create.isPending || send.isPending || update.isPending;

  useEffect(() => {
    const media = window.matchMedia?.("(min-width: 768px)");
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
    end.current?.scrollIntoView?.({ block: "nearest" });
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

      if (current.draft === text) current.prefill("", current.attachments);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send message");
    }
  }

  async function changeModel() {
    const next = model === "default" ? "deep" : "default";
    setError(null);

    try {
      const id = selectedId ?? (await create.mutateAsync()).id;

      if (!selectedId) await select(id);
      await update.mutateAsync({ id, model: next });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change model");
    }
  }

  const links = useMemo(() => {
    const paths = new Map<string, { path: string; title: string }>();
    const slugs = new Map<string, { path: string; title: string }>();

    for (const node of graph.data?.nodes.toSorted((a, b) => a.id.localeCompare(b.id)) ?? []) {
      const item = { path: node.id, title: node.title };
      paths.set(linkKey(node.id), item);

      if (!slugs.has(linkKey(node.slug))) slugs.set(linkKey(node.slug), item);
    }

    return { paths, slugs };
  }, [graph.data]);

  function resolve(target: string) {
    const key = linkKey(target);

    return (key.includes("/") ? links.paths : links.slugs).get(key) ?? null;
  }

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
        className="w-full"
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
      <ul aria-label="Recent threads" className="max-h-64 overflow-auto">
        {threads.data?.map((thread) => (
          <li key={thread.id}>
            <ChatButton
              aria-current={selectedId === thread.id ? "true" : undefined}
              className="w-full justify-between"
              onClick={() => {
                void select(thread.id);
              }}
            >
              <span className="truncate">{thread.title}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {(liveRuns.some((run) => run.threadId === thread.id && isRunActive(run)) ||
                  (thread.id === selectedId && active)) && (
                  <span aria-label="Run active" className="size-2 rounded-full bg-primary" />
                )}
                <time dateTime={thread.updatedAt}>{relativeTime(thread.updatedAt)}</time>
              </span>
            </ChatButton>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <section aria-label="Chat" className="flex h-full min-h-64 flex-col gap-3 p-3 md:p-4">
      <header className="flex items-center justify-between gap-2 border-b pb-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Conversation
          </p>
          <h1 className="truncate text-base font-semibold">
            {detail.data?.thread.title ?? "Chat"}
          </h1>
        </div>
        <ChatButton aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>
          Threads
        </ChatButton>
      </header>
      {phone ? (
        <Sheet open={listOpen} onOpenChange={setListOpen}>
          <SheetContent side="bottom" showCloseButton={false}>
            <div className="space-y-3 p-4">
              <SheetTitle>Threads</SheetTitle>
              <SheetDescription>
                Choose a recent conversation or start a new thread.
              </SheetDescription>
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
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-1">
        {!selectedId && (
          <div className="mx-auto mt-10 max-w-sm space-y-3 rounded-lg border bg-background p-5 text-center">
            <span
              aria-hidden="true"
              className="mx-auto flex size-10 items-center justify-center rounded-full bg-muted text-primary"
            >
              ◆
            </span>
            <h2 className="font-medium">What would you like to work on?</h2>
            <p className="text-sm text-muted-foreground">
              Ask a question or describe a change to your vault.
            </p>
          </div>
        )}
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
        {messages.map((message) =>
          message.role === "user" ? (
            <article
              key={message.id}
              aria-label="Your message"
              className="ml-auto w-fit max-w-lg space-y-2 rounded-lg border bg-muted p-3"
            >
              <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>
              {message.attachments.length > 0 && (
                <p className="break-all font-mono text-xs text-subtle-foreground">
                  {message.attachments.join(", ")}
                </p>
              )}
            </article>
          ) : (
            <article
              key={message.id}
              aria-label="Assistant message"
              className="mr-auto max-w-full space-y-2 border-l-2 border-primary/40 pl-3 text-sm"
              aria-live={message.id.startsWith("stream-") ? "polite" : "off"}
            >
              <Markdown text={message.text} resolve={resolve} links="chip" />
              <ToolTrace steps={message.tools} />
              {runs.flatMap((run) =>
                run.id === message.runId ? [<RunDetails key={run.id} run={run} />] : [],
              )}
            </article>
          ),
        )}
        {runs.flatMap((run) =>
          messages.some((message) => message.role === "assistant" && message.runId === run.id)
            ? []
            : [<RunDetails key={run.id} run={run} />],
        )}
        <div ref={end} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Composer
        model={model}
        active={active}
        pending={pending || Boolean(selectedId && !detail.data)}
        onSend={() => {
          void submit();
        }}
        onModel={() => {
          void changeModel();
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
