import "./issues.css";

import { ISSUE_STATUSES, type AppTask, type IssueStatus, type ProjectIssue } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Folder,
  ListChecks,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { relativeAge } from "../../lib/format.ts";
import { useRemoveIssue, useUpdateIssue } from "../../lib/issues.ts";
import { Button } from "../ui/button.tsx";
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { ConvertToTaskDialog } from "./convert-to-task-dialog.tsx";
import { IssueDialog } from "./issue-dialog.tsx";
import { ISSUE_PRIORITY_META, ISSUE_STATUS_META, ISSUE_TYPE_META } from "./issue-meta.ts";

export function IssueRow({
  issue,
  today,
  showProject = false,
  linkedTask,
}: {
  issue: ProjectIssue;
  today: string;
  showProject?: boolean;
  linkedTask?: AppTask;
}) {
  const update = useUpdateIssue();
  const remove = useRemoveIssue();
  const [editing, setEditing] = useState(false);
  const [converting, setConverting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const typeMeta = ISSUE_TYPE_META[issue.type];
  const TypeIcon = typeMeta.icon;
  const statusMeta = ISSUE_STATUS_META[issue.status];
  const StatusIcon = statusMeta.icon;
  const createdDate = issue.createdAt.slice(0, 10);

  function setStatus(nextStatus: IssueStatus) {
    if (nextStatus === issue.status || update.isPending) return;
    const previous = issue.status;

    update.mutate(
      { id: issue.id, baseHash: issue.hash, status: nextStatus },
      {
        onSuccess: (saved) => {
          toast(`Moved “${saved.title}” to ${ISSUE_STATUS_META[nextStatus].label}`, {
            action: {
              label: "Undo",
              onClick: () =>
                update.mutate({ id: saved.id, baseHash: saved.hash, status: previous }),
            },
          });
        },
      },
    );
  }

  function toggleArchive() {
    if (update.isPending) return;
    const nextArchived = !issue.archived;

    update.mutate(
      { id: issue.id, baseHash: issue.hash, archived: nextArchived },
      {
        onSuccess: (saved) => {
          toast(nextArchived ? `Archived “${saved.title}”` : `Restored “${saved.title}”`, {
            action: {
              label: "Undo",
              onClick: () =>
                update.mutate({ id: saved.id, baseHash: saved.hash, archived: !nextArchived }),
            },
          });
        },
      },
    );
  }

  return (
    <>
      <li
        data-issue-row
        data-done={issue.status === "done" ? "true" : undefined}
        data-archived={issue.archived ? "true" : undefined}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-issue-status-btn
              data-status={issue.status}
              aria-label={`Change status for ${issue.title} (currently ${statusMeta.label})`}
              data-tip={`Status: ${statusMeta.label}`}
            >
              <StatusIcon className="size-4" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>Status</DropdownMenuLabel>
            {ISSUE_STATUSES.map((candidate) => {
              const info = ISSUE_STATUS_META[candidate];
              const Icon = info.icon;

              return (
                <DropdownMenuItem
                  key={candidate}
                  disabled={candidate === issue.status || update.isPending}
                  onSelect={() => setStatus(candidate)}
                >
                  <Icon aria-hidden="true" />
                  <span>{info.label}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        <div data-issue-body>
          <div>
            <button type="button" data-issue-title-btn onClick={() => setEditing(true)}>
              {issue.title}
            </button>
          </div>

          {issue.description.trim() && <p data-issue-description>{issue.description.trim()}</p>}

          <div data-issue-meta>
            <span data-issue-pill data-type={issue.type}>
              <TypeIcon aria-hidden="true" />
              {typeMeta.label}
            </span>

            <span data-issue-pill data-status={issue.status}>
              {statusMeta.label}
            </span>

            {issue.priority !== "normal" && (
              <span data-issue-pill data-priority={issue.priority}>
                {ISSUE_PRIORITY_META[issue.priority].label}
              </span>
            )}

            {issue.archived && (
              <span data-issue-pill>
                <Archive aria-hidden="true" />
                Archived
              </span>
            )}

            {showProject && (
              <Link data-issue-project-link to="/items/$" params={{ _splat: issue.projectPath }}>
                <Folder className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{issue.projectTitle}</span>
              </Link>
            )}

            {issue.taskId && (
              <Link to="/tasks" data-issue-pill data-task-link={linkedTask?.done ? "done" : "open"}>
                <ListChecks aria-hidden="true" />
                {linkedTask ? (linkedTask.done ? "Task done" : "In tasks") : "Linked task"}
              </Link>
            )}

            <time
              className="text-xs tabular-nums text-muted-foreground"
              dateTime={issue.createdAt}
              data-tip={`Created ${createdDate}`}
            >
              {relativeAge(createdDate, today)}
            </time>
          </div>
        </div>

        <div data-issue-actions>
          {!issue.archived && issue.status === "evaluating" && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={update.isPending}
              aria-label={`Move ${issue.title} to To do`}
              onClick={() => setStatus("todo")}
            >
              <ArrowRight aria-hidden="true" />
              <span>To do</span>
            </Button>
          )}

          {!issue.archived && !issue.taskId && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Convert ${issue.title} to task`}
              data-tip="Convert to task"
              onClick={() => setConverting(true)}
            >
              <ListPlus aria-hidden="true" />
            </Button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`More actions for ${issue.title}`}
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setEditing(true)}>
                <Pencil aria-hidden="true" />
                Edit issue
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setConverting(true)}>
                <ListPlus aria-hidden="true" />
                {issue.taskId ? "Create another task" : "Convert to task"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {issue.status === "evaluating" ? (
                <DropdownMenuItem onSelect={() => setStatus("todo")}>
                  <ArrowRight aria-hidden="true" />
                  Move to To do
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => setStatus("evaluating")}>
                  <ArrowRight aria-hidden="true" />
                  Move to To evaluate
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={toggleArchive}>
                {issue.archived ? (
                  <>
                    <ArchiveRestore aria-hidden="true" />
                    Unarchive
                  </>
                ) : (
                  <>
                    <Archive aria-hidden="true" />
                    Archive
                  </>
                )}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden="true" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </li>

      <IssueDialog issue={issue} open={editing} onOpenChange={setEditing} trigger={false} />
      <ConvertToTaskDialog issue={issue} open={converting} onOpenChange={setConverting} />

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this issue?</DialogTitle>
            <DialogDescription>
              “{issue.title}” will be permanently removed from your vault.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={remove.isPending}
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate(
                  { id: issue.id, baseHash: issue.hash },
                  {
                    onSuccess: () => {
                      setConfirmDelete(false);
                      toast.success("Issue deleted");
                    },
                  },
                );
              }}
            >
              {remove.isPending ? "Deleting…" : "Delete issue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
