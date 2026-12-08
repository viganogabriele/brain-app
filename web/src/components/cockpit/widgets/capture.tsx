import {
  parseTaskInput,
  rankTasks,
  taskBucket,
  type AppTask,
  type Collection,
  type CreateItemRequest,
  type YamlValue,
} from "@brain/shared";
import { Link } from "@tanstack/react-router";
import {
  ArrowUp,
  CheckCheck,
  CornerDownLeft,
  ExternalLink,
  Flag,
  Link2,
  MessageSquareOff,
  Sparkles,
  Type,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useChatDock } from "../../../lib/chat-dock.tsx";
import { useCreateItem } from "../../../lib/ops.ts";
import { useLinkTargets } from "../../../lib/queries.ts";
import { useCreateTask, useTaskActions, useTaskLists, useTasks } from "../../../lib/tasks.ts";
import { cn } from "../../../lib/utils.ts";
import { Markdown } from "../../markdown/markdown.tsx";
import { NewItemFormDialog } from "../../edit/new-item-dialog.tsx";
import { SmartTaskField, TaskChips, useTaskDraft } from "../../tasks/smart-input.tsx";
import { TaskCheck } from "../../tasks/task-check.tsx";
import { TaskDialog } from "../../tasks/task-dialog.tsx";
import { dueText } from "../../tasks/task-format.ts";
import { VaultIcon } from "../vault-icon.tsx";
import { WidgetEmpty, WidgetLoading, queryState } from "./parts.tsx";
import { bool, num, record, str, strings, type WidgetProps } from "./types.ts";

/* ---- tasks --------------------------------------------------------------------------------------- */

function TaskRow({
  task,
  today,
  onOpen,
}: {
  task: AppTask;
  today: string;
  onOpen: (task: AppTask) => void;
}) {
  const actions = useTaskActions();
  const bucket = taskBucket(task, today);

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.24 } }}
      data-widget-task
      data-priority={task.priority}
      className="group flex min-h-11 items-center gap-3 rounded-2xl px-3 py-1.5 transition-colors hover:bg-raised"
    >
      <TaskCheck
        checked={task.done}
        priority={task.priority}
        label={`Complete ${task.title}`}
        onChange={(done) => actions.toggle(task, done)}
      />
      <button
        type="button"
        onClick={() => onOpen(task)}
        aria-label={`Open task: ${task.title}`}
        className={cn(
          "min-w-0 flex-1 truncate rounded-md text-left text-sm transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
          task.done && "text-muted-foreground line-through",
        )}
        title={task.notes ? `${task.title}\n\n${task.notes}` : task.title}
      >
        {task.title}
      </button>
      {task.priority === "high" && (
        <Flag aria-label="High priority" className="size-3.5 shrink-0 text-destructive" />
      )}
      {task.due && (
        <span data-widget-task-due data-bucket={bucket} className="shrink-0 text-xs tabular-nums">
          {bucket === "overdue" && <span className="sr-only">Overdue, </span>}
          {dueText(task.due, today)}
        </span>
      )}
    </motion.li>
  );
}

export function TasksWidget({ options, meta }: WidgetProps) {
  const tasks = useTasks();
  const lists = useTaskLists();
  const create = useCreateTask();
  const show = str(options.show, "open");
  const limit = num(options.limit, 7);
  const listName = str(options.list);
  const list = lists.data?.find((entry) => entry.name.toLowerCase() === listName.toLowerCase());
  const today = meta.today;

  const draft = useTaskDraft({
    listId: list?.id ?? null,
    due: show === "open" ? null : today,
  });

  const visible = useMemo(() => {
    const all = (tasks.data ?? [])
      .filter((task) => !task.done)
      .filter((task) => !listName || task.listId === (list?.id ?? "__none__"))
      .filter((task) =>
        show === "due"
          ? task.due !== null && task.due <= today
          : show === "today"
            ? task.due === today
            : true,
      );

    // Most pressing first: overdue, due soon, high priority, then what has waited longest.
    return rankTasks(all, today).slice(0, limit);
  }, [tasks.data, show, today, limit, listName, list]);

  const [opened, setOpened] = useState<AppTask | null>(null);
  // The dialog follows the task as it changes (or closes when it is gone).
  const openedTask = opened ? tasks.data?.find((task) => task.id === opened.id) : undefined;
  const state = queryState(tasks, <WidgetLoading rows={4} />);

  return (
    <div className="flex h-full flex-col gap-3">
      {state ??
        (visible.length === 0 ? (
          <WidgetEmpty icon={<CheckCheck className="size-5" />}>
            {listName && !list
              ? `No task list called “${listName}”.`
              : show === "open"
                ? "No open tasks."
                : show === "today"
                  ? "Nothing due today."
                  : "Nothing due or overdue."}
          </WidgetEmpty>
        ) : (
          <ul className="-mx-3 flex flex-col">
            <AnimatePresence initial={false}>
              {visible.map((task) => (
                <TaskRow key={task.id} task={task} today={today} onOpen={setOpened} />
              ))}
            </AnimatePresence>
          </ul>
        ))}
      {openedTask && (
        <TaskDialog
          task={openedTask}
          trigger={false}
          open
          onOpenChange={(open) => !open && setOpened(null)}
        />
      )}
      <div className="relative mt-auto flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <form
            data-widget-quick-add
            className="field-shell flex min-w-0 flex-1 items-center gap-2 rounded-full px-4"
            onSubmit={(event) => {
              event.preventDefault();

              if (!draft.input) return;
              const text = draft.text;

              // Optimistic: the task shows at once; a failure puts the text back.
              create.mutate(draft.input, { onError: () => draft.setText(text) });
              draft.reset();
            }}
          >
            <SmartTaskField
              draft={draft}
              label="Quick add task"
              placeholder="Add a task… try “tomorrow !high”"
              className="min-w-0 flex-1"
              onKeyDown={(event) => {
                if (event.key === "Escape" && draft.text) draft.reset();
              }}
            />
            <CornerDownLeft aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </form>
        </div>
        {/* Above the field, so what was understood never changes the widget's height. */}
        {draft.parsed.tokens.length > 0 && (
          <div data-widget-chips>
            <TaskChips draft={draft} />
          </div>
        )}
      </div>
    </div>
  );
}

/** The open-task count beside the Tasks widget's title. */
export function TasksAside() {
  const tasks = useTasks();

  if (!tasks.data) return null;
  const open = tasks.data.filter((task) => !task.done).length;

  return (
    <span className="widget-count" title={`${open} open tasks`}>
      {open}
      <span className="sr-only"> open</span>
    </span>
  );
}

/* ---- capture ------------------------------------------------------------------------------------- */

/** Required fields, other than the title, that capture cannot fill on its own (booleans start false). */
function missingFields(collection: Collection): string[] {
  const titleField = collection.titleField ?? "title";

  return collection.fields
    .filter((field) => field.required && field.name !== titleField && field.type !== "boolean")
    .map((field) => field.name);
}

function booleanDefaults(collection: Collection): CreateItemRequest["fields"] {
  return Object.fromEntries(
    collection.fields
      .filter((field) => field.required && field.type === "boolean")
      .map((field) => [field.name, false]),
  );
}

export function CaptureWidget({ options, meta, block }: WidgetProps) {
  const createTask = useCreateTask();
  const taskLists = useTaskLists();
  const createItem = useCreateItem();
  const chat = useChatDock();
  const [text, setText] = useState("");
  const [form, setForm] = useState<{ collection: Collection; title: string } | null>(null);
  const wanted = strings(options.targets);
  const collections = meta.collections.filter((collection) => !collection.doneField);

  // `targets:` lists what to offer, in its order; empty offers tasks, the first collections and ask.
  const available = [
    { id: "task", label: "Task" },
    ...collections.map((collection) => ({ id: collection.name, label: collection.label })),
    ...(meta.agent.enabled ? [{ id: "ask", label: "Ask" }] : []),
  ];

  const targets =
    wanted.length > 0
      ? wanted.flatMap((id) => available.filter((entry) => entry.id === id))
      : available.filter(
          (entry) =>
            entry.id === "task" ||
            entry.id === "ask" ||
            collections.slice(0, 3).some((collection) => collection.name === entry.id),
        );

  const [chosen, setChosen] = useState<string | null>(null);
  const target = targets.some((entry) => entry.id === chosen) ? chosen : (targets[0]?.id ?? null);

  function submit() {
    const value = text.trim();

    if (!value || !target) return;

    if (target === "task") {
      // The same phrases as the Tasks page: "tomorrow", "venerdì", "!high", "#list".
      const parsed = parseTaskInput(value, { today: meta.today, lists: taskLists.data ?? [] });

      const when = parsed.due ? ` · ${dueText(parsed.due, meta.today)}` : "";

      createTask.mutate(
        {
          title: (parsed.title || value).slice(0, 500),
          notes: "",
          due: parsed.due,
          priority: parsed.priority ?? "normal",
          listId: parsed.listId,
        },
        {
          onSuccess: () => toast.success(`Task captured${when}`),
          // The task shows at once; a failure puts the text back so nothing typed is lost.
          onError: () => setText((current) => current || value),
        },
      );
      setText("");
    } else if (target === "ask") {
      chat.prefill(value);
      setText("");
    } else {
      const collection = collections.find((entry) => entry.name === target);

      if (!collection) return;

      // Values the vault requires are asked for, never guessed.
      if (missingFields(collection).length > 0) {
        setForm({ collection, title: value });

        return;
      }

      createItem.mutate(
        {
          collection: collection.name,
          fields: {
            ...booleanDefaults(collection),
            [collection.titleField ?? "title"]: value,
          },
        },
        {
          onSuccess: (result) => {
            setText("");
            toast.success(`Saved to ${result.path}`);
          },
        },
      );
    }
  }

  if (targets.length === 0) {
    return (
      <WidgetEmpty>
        None of the targets in the settings exist: use task, ask or a collection name.
      </WidgetEmpty>
    );
  }

  return (
    <div className="flex h-full flex-col justify-center gap-3">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Capture into">
        {targets.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="radio"
            aria-checked={target === entry.id}
            onClick={() => setChosen(entry.id)}
            className={cn(
              "relative isolate rounded-full px-3 py-1 text-xs transition-colors",
              target === entry.id
                ? "text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {target === entry.id && (
              <motion.span
                layoutId={`capture-${block.id}`}
                className="absolute inset-0 -z-10 rounded-full bg-primary"
              />
            )}
            {entry.label}
          </button>
        ))}
      </div>
      <form
        className="field-shell flex items-center gap-2 rounded-2xl p-2 pl-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <input
          aria-label="Capture"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={str(options.placeholder) || "What's on your mind?"}
          className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          aria-label="Capture"
          disabled={!text.trim()}
          className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-opacity disabled:opacity-30"
        >
          <ArrowUp className="size-4" />
        </button>
      </form>
      {form && (
        <NewItemFormDialog
          collection={form.collection}
          initial={{ [form.collection.titleField ?? "title"]: form.title }}
          open
          onOpenChange={(open) => !open && setForm(null)}
          onCreated={(path) => {
            setText("");
            toast.success(`Saved to ${path}`);
          }}
        />
      )}
    </div>
  );
}

/* ---- ask ----------------------------------------------------------------------------------------- */

export function AskWidget({ options, meta }: WidgetProps) {
  const chat = useChatDock();
  const [text, setText] = useState("");
  const prompts = strings(options.prompts);

  if (!meta.agent.enabled) {
    return (
      <WidgetEmpty icon={<MessageSquareOff className="size-5" />}>
        The chat is turned off on this server: set AGENT_PROVIDERS to use it.
      </WidgetEmpty>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <form
        className="field-shell group flex items-center gap-2 rounded-2xl p-1.5 pl-3"
        onSubmit={(event) => {
          event.preventDefault();

          if (text.trim()) {
            chat.prefill(text.trim());
            setText("");
          }
        }}
      >
        <Sparkles className="size-4 text-primary" />
        <input
          aria-label="Ask your brain"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Ask your brain…"
          className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </form>
      <ul className="flex flex-col gap-1.5">
        {prompts.map((prompt) => (
          <li key={prompt}>
            <button
              type="button"
              onClick={() => chat.prefill(prompt)}
              className="w-full rounded-xl px-3 py-2 text-left text-sm text-subtle-foreground transition-colors hover:bg-raised hover:text-foreground"
            >
              {prompt}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---- links --------------------------------------------------------------------------------------- */

interface LinkEntry {
  label: string;
  url: string;
  icon: string | null;
}

/** Only web and mail links open from a dashboard; anything else (`javascript:`, `data:`…) is refused. */
function safeUrl(url: string): string | null {
  try {
    const parsed = new URL(url);

    return ["http:", "https:", "mailto:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

function parseLinks(value: YamlValue | undefined): LinkEntry[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry): LinkEntry[] => {
    const line = str(entry);

    if (line) {
      const [label = "", url = label] = line.split("|").map((part) => part.trim());

      return url ? [{ label: label || url, url, icon: null }] : [];
    }

    const object = record(entry);
    const url = str(object.url);

    return url ? [{ label: str(object.label) || url, url, icon: str(object.icon) || null }] : [];
  });
}

export function LinksWidget({ options }: WidgetProps) {
  const targets = useLinkTargets();
  const links = parseLinks(options.links);

  if (links.length === 0) {
    return (
      <WidgetEmpty icon={<Link2 className="size-5" />}>
        Add links in the settings: one per line, “Label | url” or “Label | [[note]]”.
      </WidgetEmpty>
    );
  }

  return (
    <ul className="auto-grid-sm gap-2">
      {links.map((link) => {
        const wiki = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/.exec(link.url)?.[1]?.trim();

        const node = wiki
          ? targets.data?.find(
              (entry) => entry.slug === wiki || entry.id === wiki || entry.id === `${wiki}.md`,
            )
          : undefined;

        const href = wiki ? null : safeUrl(link.url);
        let host = "";

        if (node) host = "note";
        else if (wiki) host = targets.data ? `no note “${wiki}”` : "";
        else if (href) host = new URL(href).hostname.replace(/^www\./, "") || href;
        else host = "unsupported link";

        const content = (
          <>
            <span className="flex size-8 items-center justify-center rounded-xl bg-primary-soft text-primary">
              {link.icon ? (
                <VaultIcon name={link.icon} className="size-4" />
              ) : (
                <span className="text-sm font-semibold uppercase">{link.label.slice(0, 1)}</span>
              )}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm">{link.label}</span>
              <span className="block truncate text-2xs text-muted-foreground">{host}</span>
            </span>
            {href && (
              <ExternalLink className="ml-auto size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            )}
          </>
        );

        const className =
          "group flex items-center gap-2.5 rounded-2xl border bg-raised p-2.5 transition-colors hover:bg-raised-strong";

        return (
          <li key={`${link.label}${link.url}`}>
            {node ? (
              <Link to="/items/$" params={{ _splat: node.id }} className={className}>
                {content}
              </Link>
            ) : href ? (
              <a href={href} target="_blank" rel="noreferrer noopener" className={className}>
                {content}
              </a>
            ) : (
              <span className={cn(className, "opacity-60")} title={link.url}>
                {content}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ---- text ---------------------------------------------------------------------------------------- */

export function TextWidget({ options }: WidgetProps) {
  const targets = useLinkTargets();
  const text = str(options.text);
  const big = bool(options.large, false);

  const resolve = (target: string) => {
    const found = targets.data?.find(
      (entry) => entry.slug === target || entry.id === `${target}.md`,
    );

    return found ? { path: found.id, title: found.title } : null;
  };

  if (!text) {
    return (
      <WidgetEmpty icon={<Type className="size-5" />}>
        Write something in the settings. Markdown and [[links]] work.
      </WidgetEmpty>
    );
  }

  return (
    <div className="widget-prose" data-large={big || undefined}>
      <Markdown text={text} resolve={resolve} />
    </div>
  );
}
