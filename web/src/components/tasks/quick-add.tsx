import "./tasks.css";
import { CornerDownLeft, Plus } from "lucide-react";
import { useState, type FormEvent, type Ref } from "react";
import { useCreateTask } from "../../lib/tasks.ts";
import { SmartTaskField, TaskChips, useTaskDraft } from "./smart-input.tsx";

export const QUICK_ADD_HINT = "Try “tomorrow”, “!high”, “#list” or “venerdì prossimo”";

/**
 * The quick add used on the Tasks page and Today: type a line, see what was understood, press Enter.
 * Creation is optimistic, so the field clears and the task appears at once.
 */
export function TaskQuickAdd({
  label = "Add a task",
  placeholder = "Add a task…",
  submitLabel = "Add",
  defaultListId = null,
  attachments,
  inputRef,
  shortcut,
}: {
  label?: string;
  placeholder?: string;
  submitLabel?: string;
  defaultListId?: string | null;
  /** Pages the new task is linked to. */
  attachments?: string[];
  inputRef?: Ref<HTMLInputElement>;
  /** A key shown in the field that focuses it. */
  shortcut?: string;
}) {
  const draft = useTaskDraft({ listId: defaultListId, attachments });
  const create = useCreateTask();
  const [focused, setFocused] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();

    if (!draft.input) return;
    const text = draft.text;

    create.mutate(draft.input, { onError: () => draft.setText(text) });
    draft.reset();
  }

  return (
    <form
      data-task-quick-add
      data-focused={focused || undefined}
      onSubmit={submit}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div data-task-quick-add-bar>
        <Plus data-task-quick-add-icon aria-hidden="true" />
        <SmartTaskField
          draft={draft}
          label={label}
          placeholder={placeholder}
          inputRef={inputRef}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              if (draft.text) draft.reset();
              else event.currentTarget.blur();
            }
          }}
        />
        {shortcut && !focused && !draft.text && (
          <kbd data-task-quick-add-kbd aria-hidden="true">
            {shortcut}
          </kbd>
        )}
        <button
          type="submit"
          data-task-quick-add-submit
          disabled={!draft.input}
          aria-label={submitLabel}
        >
          <span>{submitLabel}</span>
          <CornerDownLeft aria-hidden="true" />
        </button>
      </div>
      <TaskChips draft={draft} hint={focused ? QUICK_ADD_HINT : undefined} />
    </form>
  );
}
