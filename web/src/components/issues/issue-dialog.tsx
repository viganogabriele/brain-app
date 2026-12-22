import "./issues.css";

import {
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  ISSUE_TYPES,
  defaultIssueStatus,
  type IssuePriority,
  type IssueStatus,
  type IssueType,
  type ProjectIssue,
} from "@brain/shared";
import { Archive, ArchiveRestore, CircleDot, ListPlus, Trash2 } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { useCreateIssue, useRemoveIssue, useUpdateIssue } from "../../lib/issues.ts";
import { Button } from "../ui/button.tsx";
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
import { IconBadge } from "../ui/icon-badge.tsx";
import { Input } from "../ui/input.tsx";
import { SectionLabel } from "../ui/section-label.tsx";
import { SelectField } from "../ui/select-field.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { ConvertToTaskDialog } from "./convert-to-task-dialog.tsx";
import {
  ISSUE_PRIORITY_META,
  ISSUE_STATUS_META,
  ISSUE_TYPE_META,
  type ProjectOption,
} from "./issue-meta.ts";

function IssueForm({
  issue,
  projectPath,
  projectOptions,
  close,
  onConvert,
}: {
  issue?: ProjectIssue;
  projectPath?: string;
  projectOptions?: ProjectOption[];
  close: () => void;
  onConvert?: () => void;
}) {
  const create = useCreateIssue();
  const update = useUpdateIssue();
  const remove = useRemoveIssue();

  const [targetProject, setTargetProject] = useState(
    issue?.projectPath ?? projectPath ?? projectOptions?.[0]?.value ?? "",
  );

  const [title, setTitle] = useState(issue?.title ?? "");
  const [description, setDescription] = useState(issue?.description ?? "");
  const [type, setType] = useState<IssueType>(issue?.type ?? "idea");
  const [priority, setPriority] = useState<IssuePriority>(issue?.priority ?? "normal");
  const [status, setStatus] = useState<IssueStatus>(issue?.status ?? "evaluating");
  const [statusTouched, setStatusTouched] = useState(Boolean(issue));
  const [error, setError] = useState("");

  const pending = create.isPending || update.isPending || remove.isPending;

  function chooseType(next: IssueType) {
    setType(next);

    if (!statusTouched) setStatus(defaultIssueStatus(next));
  }

  function submit(event: FormEvent) {
    event.preventDefault();

    if (pending) return;

    if (!title.trim()) {
      setError("Give this issue a title.");

      return;
    }

    if (!issue && !targetProject) {
      setError("Choose a project for this issue.");

      return;
    }

    setError("");

    if (issue) {
      update.mutate(
        {
          id: issue.id,
          baseHash: issue.hash,
          title: title.trim(),
          description,
          type,
          priority,
          status,
        },
        {
          onSuccess: () => {
            toast.success("Issue updated");
            close();
          },
        },
      );
    } else {
      create.mutate(
        {
          projectPath: targetProject,
          title: title.trim(),
          description,
          type,
          priority,
          status,
        },
        {
          onSuccess: (created) => {
            toast.success(`Added issue “${created.title}”`);
            close();
          },
        },
      );
    }
  }

  function toggleArchive() {
    if (!issue || pending) return;

    update.mutate(
      {
        id: issue.id,
        baseHash: issue.hash,
        archived: !issue.archived,
      },
      {
        onSuccess: (saved) => {
          toast.success(saved.archived ? "Issue archived" : "Issue restored from archive");
          close();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {!issue && !projectPath && projectOptions && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Project</p>
          <SelectField
            label="Project"
            value={targetProject}
            options={projectOptions}
            onChange={setTargetProject}
          />
        </div>
      )}

      <div className="space-y-2">
        <label htmlFor="issue-title" className="block text-xs font-medium text-muted-foreground">
          Title
        </label>
        <Input
          id="issue-title"
          aria-label="Issue title"
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What idea, improvement, feature or bug?"
          maxLength={500}
        />
      </div>

      <div data-issue-form-grid>
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Type</p>
          <SelectField
            label="Type"
            value={type}
            options={ISSUE_TYPES.map((value) => ({
              value,
              label: ISSUE_TYPE_META[value].label,
            }))}
            onChange={(value) => {
              const matched = ISSUE_TYPES.find((entry) => entry === value);

              if (matched) chooseType(matched);
            }}
          />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Status</p>
          <SelectField
            label="Status"
            value={status}
            options={ISSUE_STATUSES.map((value) => ({
              value,
              label: ISSUE_STATUS_META[value].label,
            }))}
            onChange={(value) => {
              const matched = ISSUE_STATUSES.find((entry) => entry === value);

              if (matched) {
                setStatus(matched);
                setStatusTouched(true);
              }
            }}
          />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Priority</p>
          <SelectField
            label="Priority"
            value={priority}
            options={ISSUE_PRIORITIES.map((value) => ({
              value,
              label: ISSUE_PRIORITY_META[value].label,
            }))}
            onChange={(value) => {
              const matched = ISSUE_PRIORITIES.find((entry) => entry === value);

              if (matched) setPriority(matched);
            }}
          />
        </div>
      </div>

      <div className="space-y-2">
        <label
          htmlFor="issue-description"
          className="block text-xs font-medium text-muted-foreground"
        >
          Description
        </label>
        <Textarea
          id="issue-description"
          aria-label="Issue description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Context, motivation, acceptance criteria, or notes for AI agents…"
          maxLength={40_000}
        />
      </div>

      {issue && (
        <div data-issue-dialog-meta>
          <span>Project: {issue.projectTitle}</span>
          <span>Created: {issue.createdAt.slice(0, 10)}</span>
          <span className="truncate font-mono">{issue.path}</span>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <DialogFooter>
        {issue && (
          <div className="mr-auto flex flex-wrap items-center gap-2">
            <ConfirmAction
              title="Delete this issue?"
              description={`“${issue.title}” will be removed from the vault.`}
              actionLabel="Delete issue"
              disabled={pending}
              onConfirm={async () => {
                await remove.mutateAsync({ id: issue.id, baseHash: issue.hash });
                toast.success("Issue deleted");
                close();
              }}
              trigger={
                <Button type="button" variant="ghost" size="sm" disabled={pending}>
                  <Trash2 aria-hidden="true" />
                  Delete
                </Button>
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={toggleArchive}
            >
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
            </Button>
            {onConvert && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={onConvert}
              >
                <ListPlus aria-hidden="true" />
                {issue.taskId ? "New task" : "To task"}
              </Button>
            )}
          </div>
        )}
        <Button type="button" variant="outline" onClick={close} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : issue ? "Save issue" : "Create issue"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function IssueDialog({
  issue,
  projectPath,
  projectTitle,
  projectOptions,
  open: controlledOpen,
  onOpenChange,
  trigger,
}: {
  issue?: ProjectIssue;
  projectPath?: string;
  projectTitle?: string;
  projectOptions?: ProjectOption[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode | false;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const [converting, setConverting] = useState(false);
  const open = controlledOpen ?? localOpen;

  const setOpen = (next: boolean) => {
    setLocalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        {trigger !== false && (
          <DialogTrigger asChild>
            {trigger ?? (
              <Button
                type="button"
                variant={issue ? "ghost" : "default"}
                size={issue ? "sm" : "default"}
              >
                {issue ? "Edit" : "+ New issue"}
              </Button>
            )}
          </DialogTrigger>
        )}
        <DialogContent>
          <DialogHeader>
            <div data-issue-dialog-intro>
              <IconBadge icon={CircleDot} tone="muted" />
              <div className="space-y-1">
                {projectTitle && <SectionLabel>{projectTitle}</SectionLabel>}
                <DialogTitle>{issue ? "Edit issue" : "New issue"}</DialogTitle>
              </div>
            </div>
            <DialogDescription>
              Kept in your vault, where you and your AI agents can update it.
            </DialogDescription>
          </DialogHeader>
          {open && (
            <IssueForm
              issue={issue}
              projectPath={projectPath}
              projectOptions={projectOptions}
              close={() => setOpen(false)}
              onConvert={
                issue
                  ? () => {
                      setOpen(false);
                      setConverting(true);
                    }
                  : undefined
              }
            />
          )}
        </DialogContent>
      </Dialog>

      {issue && (
        <ConvertToTaskDialog issue={issue} open={converting} onOpenChange={setConverting} />
      )}
    </>
  );
}
