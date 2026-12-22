import "./tasks.css";
import { parseTaskInput, type TaskInput, type TaskToken } from "@brain/shared";
import { CalendarDays, Flag, ListChecks, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { useMeta } from "../../lib/queries.ts";
import { useTaskLists } from "../../lib/tasks.ts";
import { cn } from "../../lib/utils.ts";
import { dueText, PRIORITY_LABEL } from "./task-format.ts";

function localToday(): string {
  return new Date().toLocaleDateString("en-CA");
}

/**
 * A quick-add line read as you type: the title plus any date, priority and list it names. Dismissing a
 * chip keeps that phrase as plain text. `defaults` fill whatever the line does not say.
 */
export function useTaskDraft(
  defaults: { listId?: string | null; due?: string | null; attachments?: string[] } = {},
) {
  const meta = useMeta();
  const lists = useTaskLists();
  const [text, setText] = useState("");
  const [ignored, setIgnored] = useState<string[]>([]);
  const today = meta.data?.today ?? localToday();
  const listData = lists.data;

  const parsed = useMemo(
    () => parseTaskInput(text, { today, lists: listData ?? [], ignore: ignored }),
    [text, today, listData, ignored],
  );

  const input: TaskInput | null = parsed.title
    ? {
        title: parsed.title.slice(0, 500),
        notes: "",
        due: parsed.due ?? defaults.due ?? null,
        priority: parsed.priority ?? "normal",
        listId: parsed.listId ?? defaults.listId ?? null,
        ...(defaults.attachments && { attachments: defaults.attachments }),
      }
    : null;

  function label(token: TaskToken): string {
    if (token.kind === "due" && token.due) return dueText(token.due, today);

    if (token.kind === "priority" && token.priority) return PRIORITY_LABEL[token.priority];

    return listData?.find((list) => list.id === token.listId)?.name ?? token.text;
  }

  return {
    text,
    setText,
    parsed,
    input,
    today,
    label,
    dismiss: (token: TaskToken) => setIgnored((keys) => [...keys, token.key]),
    reset: () => {
      setText("");
      setIgnored([]);
    },
  };
}

export type TaskDraft = ReturnType<typeof useTaskDraft>;

/**
 * The text field of a quick add. Recognised phrases are tinted in place by a mirror layer behind the
 * transparent input, kept in step with its horizontal scroll.
 */
export function SmartTaskField({
  draft,
  label,
  placeholder,
  inputRef,
  disabled,
  className,
  onKeyDown,
}: {
  draft: TaskDraft;
  label: string;
  placeholder: string;
  inputRef?: Ref<HTMLInputElement>;
  disabled?: boolean;
  className?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const mirror = useRef<HTMLDivElement>(null);
  const { text, parsed } = draft;

  const sync = (input: HTMLInputElement) => {
    if (mirror.current) mirror.current.scrollLeft = input.scrollLeft;
  };

  const segments: Array<{ text: string; token?: TaskToken }> = [];
  let cursor = 0;

  for (const token of parsed.tokens) {
    if (token.start > cursor) segments.push({ text: text.slice(cursor, token.start) });
    segments.push({ text: token.text, token });
    cursor = token.end;
  }

  if (cursor < text.length) segments.push({ text: text.slice(cursor) });

  return (
    <div data-smart-field className={className}>
      <div ref={mirror} data-smart-mirror aria-hidden="true">
        {segments.map((segment, index) =>
          segment.token ? (
            <mark key={index} data-kind={segment.token.kind}>
              {segment.text}
            </mark>
          ) : (
            <span key={index}>{segment.text}</span>
          ),
        )}
        {/* Room for the caret at the end, so the mirror scrolls as far as the input. */}{" "}
      </div>
      <input
        ref={inputRef}
        aria-label={label}
        placeholder={placeholder}
        value={text}
        disabled={disabled}
        maxLength={600}
        autoComplete="off"
        spellCheck
        data-smart-input
        onChange={(event) => {
          draft.setText(event.target.value);
          sync(event.target);
        }}
        onScroll={(event) => sync(event.currentTarget)}
        onSelect={(event) => sync(event.currentTarget)}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}

const ICONS = { due: CalendarDays, priority: Flag, list: ListChecks } as const;

/** What the quick add understood, one removable chip per phrase. */
export function TaskChips({
  draft,
  hint,
  className,
}: {
  draft: TaskDraft;
  hint?: string;
  className?: string;
}) {
  const tokens = draft.parsed.tokens;

  return (
    <div data-smart-chips className={cn(className)} aria-live="polite">
      <AnimatePresence initial={false} mode="popLayout">
        {tokens.map((token) => {
          const Icon = ICONS[token.kind];

          return (
            <motion.span
              key={token.key}
              layout
              initial={{ opacity: 0, scale: 0.85, y: 2 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.12 } }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              data-smart-chip
              data-kind={token.kind}
              data-priority={token.priority}
            >
              <Icon aria-hidden="true" />
              <span>{draft.label(token)}</span>
              <button
                type="button"
                aria-label={`Keep “${token.text}” as text`}
                data-tip="Keep as text"
                onClick={() => draft.dismiss(token)}
              >
                <X aria-hidden="true" />
              </button>
            </motion.span>
          );
        })}
        {tokens.length === 0 && hint && (
          <motion.span
            key="hint"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            data-smart-hint
          >
            {hint}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
