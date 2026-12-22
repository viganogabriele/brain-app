import "./tasks.css";
import { Attachments } from "../documents.tsx";
import { Share2, Trash2 } from "lucide-react";
import { ShareDialog } from "./share-dialog.tsx";
import type { AppTask, TaskPriority } from "@brain/shared";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import {
  useCreateTask,
  useTaskActions,
  useTaskLists,
  useTasks,
  useUpdateTask,
} from "../../lib/tasks.ts";
import { Button } from "../ui/button.tsx";
import { DatePicker } from "../ui/date-picker.tsx";
import { Input } from "../ui/input.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { SelectField } from "../ui/select-field.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog.tsx";

function TaskForm({
  task,
  defaultListId,
  defaultAttachments,
  close,
  onShare,
}: {
  task?: AppTask;
  defaultListId?: string | null;
  defaultAttachments?: string[];
  close: () => void;
  /** Opens the share dialog for the saved task. */
  onShare: (id: string) => void;
}) {
  const lists = useTaskLists();
  const actions = useTaskActions();
  const [listId, setListId] = useState(task?.listId ?? defaultListId ?? null);
  const [baseVersion] = useState(task?.version ?? 0);
  const [title, setTitle] = useState(task?.title ?? "");
  const [attachments, setAttachments] = useState(task ? task.attachments : defaultAttachments);
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [due, setDue] = useState(task?.due ?? "");
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? "normal");
  const [error, setError] = useState("");
  const create = useCreateTask();
  const update = useUpdateTask();
  const pending = create.isPending || update.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    save(false);
  }

  function save(share: boolean) {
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
    else
      void create.mutateAsync(input).then(
        (created) => share && onShare(created.id),
        // The mutation already reported the failure.
        () => undefined,
      );
    close();

    if (task && share) onShare(task.id);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="task-title" className="block text-xs font-medium text-muted-foreground">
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
        <label htmlFor="task-notes" className="block text-xs font-medium text-muted-foreground">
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
        <p className="pb-2 text-xs font-medium text-muted-foreground">Linked to</p>
        <Attachments
          paths={attachments}
          onChange={setAttachments}
          label="Link a page or document"
        />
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
            aria-label="Delete task"
            disabled={pending}
            onClick={() => {
              actions.remove(task);
              close();
            }}
          >
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        )}
        <Button type="button" variant="outline" disabled={pending} onClick={() => save(true)}>
          <Share2 aria-hidden="true" />
          {task ? "Save and share" : "Create and share"}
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
  defaultAttachments,
  open: controlledOpen,
  onOpenChange,
  trigger = true,
}: {
  task?: AppTask;
  defaultListId?: string | null;
  /** Pages a new task starts linked to. */
  defaultAttachments?: string[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** False when something else (a row's title or menu) opens the dialog. */
  trigger?: boolean;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const [sharing, setSharing] = useState<{ id: string; open: boolean } | null>(null);
  const shared = useTasks().data?.find((entry) => entry.id === sharing?.id);

  const setOpen = (next: boolean) => {
    setLocalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        {trigger && (
          <DialogTrigger asChild>
            <Button type="button" aria-label="New task">
              + New task
            </Button>
          </DialogTrigger>
        )}
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{task ? "Edit task" : "New task"}</DialogTitle>
          </DialogHeader>
          {open && (
            <TaskForm
              task={task}
              defaultListId={defaultListId}
              defaultAttachments={defaultAttachments}
              close={() => setOpen(false)}
              onShare={(id) => setSharing({ id, open: true })}
            />
          )}
        </DialogContent>
      </Dialog>
      {sharing && shared && (
        <ShareDialog
          task={shared}
          open={sharing.open}
          onClose={() => setSharing({ ...sharing, open: false })}
        />
      )}
    </>
  );
}
