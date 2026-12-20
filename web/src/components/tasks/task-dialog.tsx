import "./tasks.css";
import { Attachments } from "../documents.tsx";
import { ListChecks } from "lucide-react";
import { IconBadge } from "../ui/icon-badge.tsx";
import { SectionLabel } from "../ui/section-label.tsx";
import type { AppTask, TaskPriority } from "@brain/shared";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { useCreateTask, useUpdateTask, useTaskLists, useTaskActions } from "../../lib/tasks.ts";
import { Button } from "../ui/button.tsx";
import { DatePicker } from "../ui/date-picker.tsx";
import { Input } from "../ui/input.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { SelectField } from "../ui/select-field.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog.tsx";

function TaskForm({
  task,
  defaultListId,
  close,
}: {
  task?: AppTask;
  defaultListId?: string | null;
  close: () => void;
}) {
  const lists = useTaskLists();
  const actions = useTaskActions();
  const [listId, setListId] = useState(task?.listId ?? defaultListId ?? null);
  const [baseVersion] = useState(task?.version ?? 0);
  const [title, setTitle] = useState(task?.title ?? "");
  const [attachments, setAttachments] = useState(task?.attachments);
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [due, setDue] = useState(task?.due ?? "");
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? "normal");
  const [error, setError] = useState("");
  const create = useCreateTask();
  const update = useUpdateTask();
  const pending = create.isPending || update.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();

    if (pending) return;

    if (!title.trim()) {
      setError("Give this task a title.");

      return;
    }

    if (due && !z.iso.date().safeParse(due).success) {
      setError("Choose a full date for the deadline.");

      return;
    }

    const input = {
      title: title.trim(),
      ...(attachments && { attachments }),
      notes,
      due: due || null,
      priority,
      listId,
    };

    // Saves are optimistic: the list shows the change at once and a failure comes back as a toast.
    if (task) update.mutate({ ...input, id: task.id, version: baseVersion });
    else create.mutate(input);
    close();
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="task-title" className="text-xs font-medium text-muted-foreground">
          Task
        </label>
        <Input
          id="task-title"
          aria-label="Task title"
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What needs to get done?"
          maxLength={500}
        />
      </div>
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">List</p>
        <SelectField
          label="Task list"
          value={listId ?? ""}
          options={[
            { value: "", label: "Inbox" },
            ...(lists.data ?? []).map((list) => ({ value: list.id, label: list.name })),
          ]}
          onChange={(id) => setListId(id || null)}
        />
        {lists.error && (
          <p role="alert" className="text-sm text-destructive">
            {lists.error.message}
          </p>
        )}
      </div>
      <div data-task-form-options>
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Due date</p>
          <DatePicker label="Due date" value={due} onChange={setDue} />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Priority</p>
          <SelectField
            label="Priority"
            value={priority}
            options={[
              { value: "normal", label: "Normal" },
              { value: "high", label: "High" },
              { value: "low", label: "Low" },
            ]}
            onChange={(value) => setPriority(z.enum(["normal", "high", "low"]).parse(value))}
          />
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor="task-notes" className="text-xs font-medium text-muted-foreground">
          Notes
        </label>
        <Textarea
          id="task-notes"
          aria-label="Task notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Optional context or a next step"
          maxLength={20_000}
        />
      </div>
      <div>
        <Attachments paths={attachments} onChange={setAttachments} />
      </div>
      {(error || create.error || update.error) && (
        <p role="alert" className="text-sm text-destructive">
          {error || create.error?.message || update.error?.message}
        </p>
      )}
      <DialogFooter>
        {task && (
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              actions.remove(task);
              close();
            }}
          >
            Delete task
          </Button>
        )}
        <Button type="button" variant="outline" onClick={close} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : task ? "Save task" : "Create task"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function TaskDialog({
  task,
  defaultListId,
  open: controlledOpen,
  onOpenChange,
  trigger = true,
}: {
  task?: AppTask;
  defaultListId?: string | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** False when something else (a row's title or menu) opens the dialog. */
  trigger?: boolean;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;

  const setOpen = (next: boolean) => {
    setLocalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && (
        <DialogTrigger asChild>
          <Button
            type="button"
            variant={task ? "ghost" : "default"}
            size={task ? "sm" : "default"}
            aria-label={task ? `Edit task: ${task.title}` : "New task"}
          >
            {task ? "Edit" : "+ New task"}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <div data-task-dialog-intro>
            <IconBadge icon={ListChecks} tone="muted" />
            <div className="space-y-1">
              <SectionLabel>Next action</SectionLabel>
              <DialogTitle>{task ? "Edit task" : "New task"}</DialogTitle>
            </div>
          </div>
          <DialogDescription>Task details</DialogDescription>
        </DialogHeader>
        {open && (
          <TaskForm task={task} defaultListId={defaultListId} close={() => setOpen(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
