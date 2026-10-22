import "./tasks.css";
import { FolderOpen } from "lucide-react";
import { IconBadge } from "../ui/icon-badge.tsx";
import { SectionLabel } from "../ui/section-label.tsx";
import type { TaskList } from "@brain/shared";
import { useState, type FormEvent } from "react";
import { useSaveTaskList, useRemoveTaskList } from "../../lib/tasks.ts";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { ConfirmAction } from "../ui/confirm-action.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog.tsx";

function ListForm({ list, onSaved }: { list?: TaskList; onSaved: (id: string) => void }) {
  const [name, setName] = useState(list?.name ?? "");
  const save = useSaveTaskList();

  function submit(event: FormEvent) {
    event.preventDefault();

    if (!name.trim() || save.isPending) return;
    save.mutate({ name: name.trim(), id: list?.id }, { onSuccess: (result) => onSaved(result.id) });
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="task-list-name" className="text-xs font-medium text-muted-foreground">
          List name
        </label>
        <Input
          id="task-list-name"
          aria-label="List name"
          placeholder="Give your list a name"
          autoFocus
          value={name}
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={!name.trim() || save.isPending}>
          {save.isPending ? "Saving…" : list ? "Save list" : "Create list"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ListDialog({ list, onSaved }: { list?: TaskList; onSaved: (id: string) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {list ? "Rename list" : "+ New list"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <div data-task-dialog-intro>
            <IconBadge icon={FolderOpen} tone="muted" />
            <div className="space-y-1">
              <SectionLabel>A place for your tasks</SectionLabel>
              <DialogTitle>{list ? "Rename list" : "New list"}</DialogTitle>
            </div>
          </div>
          <DialogDescription>Task list name</DialogDescription>
        </DialogHeader>
        {open && (
          <ListForm
            list={list}
            onSaved={(id) => {
              setOpen(false);
              onSaved(id);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function RemoveList({ list, onRemoved }: { list: TaskList; onRemoved: () => void }) {
  const remove = useRemoveTaskList();

  return (
    <ConfirmAction
      title={`Delete ${list.name}?`}
      description="Tasks in this list will move to Inbox."
      trigger={
        <Button variant="ghost" size="sm">
          Delete list
        </Button>
      }
      onConfirm={async () => {
        await remove.mutateAsync(list.id);
        onRemoved();
      }}
    />
  );
}
