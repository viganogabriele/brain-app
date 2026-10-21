import type { Thread } from "@brain/shared";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useRemoveThread, useUpdateThread } from "../../lib/chat.ts";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";

export function ConversationActions({
  thread,
  blocked,
  onDeleted,
}: {
  thread: Thread;
  blocked: boolean;
  onDeleted: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"rename" | "delete" | null>(null);
  const [title, setTitle] = useState(thread.title);
  const update = useUpdateThread();
  const remove = useRemoveThread();
  const pending = update.isPending || remove.isPending;
  const label = thread.title || "New chat";

  function open(next: "rename" | "delete") {
    setTitle(thread.title);
    update.reset();
    remove.reset();
    setMode(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();

    if (pending || (mode === "rename" && !title.trim())) return;

    try {
      if (mode === "rename") await update.mutateAsync({ id: thread.id, title: title.trim() });
      else {
        await remove.mutateAsync(thread.id);
        await onDeleted();
      }

      setMode(null);
    } catch {
      /* Mutation state keeps the dialog open with its error. */
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Conversation actions: ${label}`}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => open("rename")}>
            <Pencil aria-hidden="true" />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem disabled={blocked} onSelect={() => open("delete")}>
            <Trash2 aria-hidden="true" />
            Delete conversation
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={mode !== null}
        onOpenChange={(next) => {
          if (!next && !pending) setMode(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {mode === "rename" ? "Rename conversation" : "Delete conversation?"}
            </DialogTitle>
            <div className={mode === "rename" ? "sr-only" : undefined}>
              <DialogDescription>
                {mode === "rename"
                  ? label
                  : "Messages will be deleted. Files in your vault will stay unchanged."}
              </DialogDescription>
            </div>
          </DialogHeader>
          <form onSubmit={(event) => void submit(event)} className="space-y-5">
            {mode === "rename" ? (
              <Input
                autoFocus
                aria-label="Conversation title"
                value={title}
                maxLength={200}
                onChange={(event) => setTitle(event.target.value)}
              />
            ) : (
              <p className="break-words font-medium">{label}</p>
            )}
            {(update.error || remove.error) && (
              <p role="alert" className="text-sm text-destructive">
                {update.error?.message ?? remove.error?.message}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => setMode(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={mode === "rename" ? "default" : "destructive"}
                disabled={pending || (mode === "rename" && !title.trim())}
              >
                {pending ? "Saving…" : mode === "rename" ? "Save title" : "Delete conversation"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
