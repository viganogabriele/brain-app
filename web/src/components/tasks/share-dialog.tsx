import "./tasks.css";
import type { AppTask } from "@brain/shared";
import { Check, Copy, Link2Off, Send } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { canSend, copyWhenReady, sendLink, shareLink } from "../../lib/share-link.ts";
import { useTaskShare } from "../../lib/tasks.ts";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { Switch } from "../ui/switch.tsx";
import { shareState } from "./task-format.ts";

function ShareForm({ task }: { task: AppTask }) {
  const { share, unshare } = useTaskShare();
  const [person, setPerson] = useState(task.share?.person ?? "");
  const [withNotes, setWithNotes] = useState(task.share?.withNotes ?? false);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const send = canSend();
  const state = task.share ? shareState(task) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();

    const ready = share
      .mutateAsync({ id: task.id, person: person.trim(), withNotes })
      .then((result) => {
        const url = shareLink(result.key);
        setLink(url);

        if (result.replaced) toast("This is a new link. The old one no longer works.");

        return url;
      });

    if (send) {
      const url = await ready.catch(() => null);

      if (url) await sendLink(task.title, url);

      return;
    }

    const done = await copyWhenReady(ready);

    if (!done) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
    toast.success("Link copied. Send it to your friend.");
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="grid gap-5">
      {task.share && state && (
        <div data-share-status data-tone={state.tone}>
          <p>
            <span data-share-dot aria-hidden="true" />
            {state.label}
          </p>
          {task.share.note && <blockquote>{task.share.note}</blockquote>}
        </div>
      )}
      <div className="space-y-2">
        <label htmlFor="share-person" className="block text-xs font-medium text-muted-foreground">
          Who is it for? <span className="font-normal">Only you see this.</span>
        </label>
        <Input
          id="share-person"
          value={person}
          maxLength={80}
          autoComplete="off"
          placeholder="Name (optional)"
          onChange={(event) => setPerson(event.target.value)}
        />
      </div>
      {task.notes.trim() && (
        <label className="flex items-center justify-between gap-4 text-sm">
          <span>Include my notes</span>
          <Switch
            checked={withNotes}
            onCheckedChange={setWithNotes}
            aria-label="Include my notes"
          />
        </label>
      )}
      <Button type="submit" size="lg" layout="full" disabled={share.isPending}>
        {copied ? (
          <Check aria-hidden="true" />
        ) : send ? (
          <Send aria-hidden="true" />
        ) : (
          <Copy aria-hidden="true" />
        )}
        {share.isPending ? "Creating link…" : copied ? "Copied" : send ? "Send link" : "Copy link"}
      </Button>
      {link && (
        <Input
          aria-label="Link to share"
          readOnly
          value={link}
          onFocus={(event) => event.target.select()}
        />
      )}
      {task.share && (
        <div data-share-stop>
          <span>Works until {new Date(task.share.expiresAt).toLocaleDateString("en-GB")}</span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={unshare.isPending}
            onClick={() => {
              setLink("");
              unshare.mutate(task.id);
            }}
          >
            <Link2Off aria-hidden="true" />
            Stop sharing
          </Button>
        </div>
      )}
    </form>
  );
}

/** Sends one task to someone without an account: they open a link, set a status, leave a note. */
export function ShareDialog({
  task,
  open,
  onClose,
}: {
  task: AppTask;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share this task</DialogTitle>
          <DialogDescription>
            “{task.title}”. Whoever has the link sees only this task and can update it, with no
            account needed.
          </DialogDescription>
        </DialogHeader>
        <ShareForm task={task} />
      </DialogContent>
    </Dialog>
  );
}
