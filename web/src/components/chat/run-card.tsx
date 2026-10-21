import { Disclosure } from "../ui/disclosure.tsx";
import type { Run, ToolKind, ToolStep } from "@brain/shared";
import { LoaderCircle } from "lucide-react";
import { useState } from "react";

import { useRunAction, useRunDiff, useUndo } from "../../lib/chat.ts";
import { ChatButton } from "./chat-button.tsx";
import {
  Dialog,
  DialogContent,
  DialogClose,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog.tsx";

export function ToolTrace({ steps }: { steps: ToolStep[] }) {
  if (steps.length === 0) return null;
  const counts = new Map<ToolKind, number>();

  for (const step of steps) counts.set(step.kind, (counts.get(step.kind) ?? 0) + 1);

  const summary = [...counts]
    .map(([kind, count]) => (kind === "check" && count === 1 ? kind : `${kind} ${count}`))
    .join(", ");

  return (
    <div className="text-sm text-muted-foreground">
      <Disclosure
        title={
          <>
            {steps.length} steps · {summary}
          </>
        }
      >
        <ol className="space-y-2 border-l pl-4 font-mono">
          {steps.map((step) => (
            <li key={step.id}>{step.summary}</li>
          ))}
        </ol>
      </Disclosure>
    </div>
  );
}

export function RunStatus({ run }: { run: Run }) {
  const label =
    run.status === "queued"
      ? "waiting for the previous run"
      : run.status === "running"
        ? "running"
        : run.status === "landing"
          ? "checking"
          : run.status === "failed"
            ? `Failed: ${run.error ?? "Something went wrong"}`
            : run.status === "stopped"
              ? "Stopped"
              : null;

  return (
    <div role="status" className="space-y-1 text-sm text-muted-foreground">
      {label && (
        <p className={run.status === "failed" ? "text-destructive" : "flex items-center gap-2"}>
          {(run.status === "running" || run.status === "landing") && (
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          )}
          {label}
        </p>
      )}
      {run.fallbackReason && (
        <p>
          via {run.provider === "codex" ? "Codex" : run.provider === "claude" ? "Claude" : "Fake"}:{" "}
          {run.fallbackReason}
        </p>
      )}
    </div>
  );
}

function Diff({ id, open }: { id: string; open: boolean }) {
  const diff = useRunDiff(id, open);

  return (
    <DialogContent showCloseButton={false}>
      <div className="max-h-96 space-y-3 overflow-auto">
        <DialogTitle>Change diff</DialogTitle>
        <DialogDescription>Unified diff for each changed file.</DialogDescription>
        {diff.isPending && <p role="status">Loading diff…</p>}
        {diff.isError && <p role="alert">{diff.error.message}</p>}
        {diff.data?.map((file) => (
          <section key={file.path} aria-label={file.path}>
            <h3 className="break-all font-mono text-sm">{file.path}</h3>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">
              {file.diff.split("\n").map((line, index) => (
                <span
                  key={`${index}-${line}`}
                  className={
                    line.startsWith("+")
                      ? "block text-primary"
                      : line.startsWith("-")
                        ? "block text-destructive"
                        : "block"
                  }
                >
                  {line}
                  {"\n"}
                </span>
              ))}
            </pre>
          </section>
        ))}
        <DialogClose asChild>
          <ChatButton>Close</ChatButton>
        </DialogClose>
      </div>
    </DialogContent>
  );
}

export function ChangeCard({ run }: { run: Run }) {
  const [open, setOpen] = useState(false);
  const undo = useUndo();
  const action = useRunAction();
  const change = run.change;

  if (!change || run.status === "no_changes") return null;
  const review = run.status === "needs_review";
  const muted = run.status === "superseded" || run.status === "rejected";

  const title = review
    ? "Needs review"
    : run.status === "applied"
      ? "Applied"
      : run.status === "superseded"
        ? "Superseded"
        : run.status === "rejected"
          ? "Rejected"
          : "Changes";

  return (
    <section
      aria-label={`${title} changes`}
      className={
        review
          ? "space-y-3 rounded-lg border border-warning p-3"
          : muted
            ? "space-y-3 rounded-lg border p-3 text-muted-foreground"
            : "space-y-3 rounded-lg border p-3"
      }
    >
      <p className="text-sm">
        {title} · {change.files.length} files{" "}
        <span className="font-mono">
          +{change.additions} −{change.deletions}
        </span>{" "}
        ·{" "}
        {change.newProblems.length === 0
          ? "✓ checks"
          : `${change.newProblems.length} check problems`}
      </p>
      {review && (
        <ul className="space-y-1 text-sm text-warning">
          {change.reviewReasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      <ul className="space-y-1 font-mono text-xs">
        {change.files.map((file) => (
          <li className="break-all" key={file.path}>
            {file.path} +{file.additions} −{file.deletions}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <ChatButton>View diff</ChatButton>
          </DialogTrigger>
          <Diff id={run.id} open={open} />
        </Dialog>
        {run.status === "applied" && (
          <ChatButton
            disabled={Boolean(change.undoCommit) || !change.commit || undo.isPending}
            onClick={() => undo.mutate(run)}
          >
            {change.undoCommit ? "Undone" : "Undo"}
          </ChatButton>
        )}
        {review && (
          <>
            <ChatButton
              primary
              disabled={action.isPending}
              onClick={() => action.mutate({ id: run.id, action: "approve" })}
            >
              Approve
            </ChatButton>
            <ChatButton
              disabled={action.isPending}
              onClick={() => action.mutate({ id: run.id, action: "reject" })}
            >
              Reject
            </ChatButton>
          </>
        )}
      </div>
      {(undo.error || action.error) && (
        <p role="alert" className="text-sm text-destructive">
          {undo.error?.message ?? action.error?.message}
        </p>
      )}
    </section>
  );
}
