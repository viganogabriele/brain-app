import "./issues.css";

import { issuePriorityToTaskPriority, type ProjectIssue, type TaskPriority } from "@brain/shared";
import { useNavigate } from "@tanstack/react-router";
import { ListChecks } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { useConvertIssueToTask } from "../../lib/issues.ts";
import { useTaskLists } from "../../lib/tasks.ts";
import { Button } from "../ui/button.tsx";
import { DatePicker } from "../ui/date-picker.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { IconBadge } from "../ui/icon-badge.tsx";
import { Input } from "../ui/input.tsx";
import { SectionLabel } from "../ui/section-label.tsx";
import { SelectField } from "../ui/select-field.tsx";
import { Textarea } from "../ui/textarea.tsx";

function ConvertForm({ issue, close }: { issue: ProjectIssue; close: () => void }) {
  const lists = useTaskLists();
  const convert = useConvertIssueToTask();
  const navigate = useNavigate();

  const initialNotes = issue.description.trim()
    ? `Project: [[${issue.projectSlug}]]\n\n${issue.description.trim()}`
    : `Project: [[${issue.projectSlug}]]`;

  const [title, setTitle] = useState(issue.title);
  const [notes, setNotes] = useState(initialNotes);
  const [due, setDue] = useState("");

  const [priority, setPriority] = useState<TaskPriority>(
    issuePriorityToTaskPriority(issue.priority),
  );

  const [listId, setListId] = useState<string | null>(null);
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();

    if (convert.isPending) return;

    if (!title.trim()) {
      setError("Give this task a title.");

      return;
    }

    if (due && !z.iso.date().safeParse(due).success) {
      setError("Choose a valid due date.");

      return;
    }

    setError("");
    convert.mutate(
      {
        id: issue.id,
        baseHash: issue.hash,
        title: title.trim(),
        notes,
        due: due || null,
        priority,
        listId,
      },
      {
        onSuccess: ({ task }) => {
          toast.success(`Created task “${task.title}”`, {
            action: {
              label: "Open Tasks",
              onClick: () => void navigate({ to: "/tasks" }),
            },
          });
          close();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="space-y-2">
        <label
          htmlFor="convert-task-title"
          className="block text-xs font-medium text-muted-foreground"
        >
          Task title
        </label>
        <Input
          id="convert-task-title"
          aria-label="Task title"
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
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
            ...(lists.data ?? []).map((entry) => ({ value: entry.id, label: entry.name })),
          ]}
          onChange={(value) => setListId(value || null)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Due date</p>
          <DatePicker label="Due date" value={due} onChange={setDue} />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Priority</p>
          <SelectField
            label="Task priority"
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
        <label
          htmlFor="convert-task-notes"
          className="block text-xs font-medium text-muted-foreground"
        >
          Notes
        </label>
        <Textarea
          id="convert-task-notes"
          aria-label="Task notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          maxLength={20_000}
        />
      </div>

      {issue.status === "evaluating" && (
        <p className="text-xs text-muted-foreground">
          This issue is currently marked <strong>To evaluate</strong> and will automatically move to{" "}
          <strong>To do</strong> once linked to the new task.
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={close} disabled={convert.isPending}>
          Cancel
        </Button>
        <Button type="submit" disabled={convert.isPending}>
          {convert.isPending ? "Creating…" : "Create task"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ConvertToTaskDialog({
  issue,
  open,
  onOpenChange,
}: {
  issue: ProjectIssue;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div data-issue-dialog-intro>
            <IconBadge icon={ListChecks} tone="muted" />
            <div className="space-y-1">
              <SectionLabel>Task manager</SectionLabel>
              <DialogTitle>Convert issue to task</DialogTitle>
            </div>
          </div>
          <DialogDescription>
            Creates a task in your task manager linked to this issue on {issue.projectTitle}.
          </DialogDescription>
        </DialogHeader>
        {open && <ConvertForm issue={issue} close={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}
