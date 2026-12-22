import "./issues.css";

import {
  ISSUE_PRIORITIES,
  ISSUE_TYPES,
  defaultIssueStatus,
  type IssuePriority,
  type IssueStatus,
  type IssueType,
} from "@brain/shared";
import { CornerDownLeft, FileText, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent, type Ref } from "react";
import { toast } from "sonner";

import { useCreateIssue } from "../../lib/issues.ts";
import { Button } from "../ui/button.tsx";
import { SelectField } from "../ui/select-field.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { ISSUE_PRIORITY_META, ISSUE_TYPE_META, type ProjectOption } from "./issue-meta.ts";

export function IssueQuickAdd({
  projectPath,
  projectOptions,
  defaultProjectPath,
  inputRef,
  shortcut,
  placeholder = "Capture an idea, feature, improvement or bug…",
}: {
  /** Fixed target project path when inside a project page. */
  projectPath?: string;
  /** Selectable projects when used in the global view. */
  projectOptions?: ProjectOption[];
  defaultProjectPath?: string;
  inputRef?: Ref<HTMLInputElement>;
  shortcut?: string;
  placeholder?: string;
}) {
  const create = useCreateIssue();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [type, setType] = useState<IssueType>("idea");
  const [status, setStatus] = useState<IssueStatus>("evaluating");
  const [statusTouched, setStatusTouched] = useState(false);
  const [priority, setPriority] = useState<IssuePriority>("normal");
  const [focused, setFocused] = useState(false);
  // The choices show once there is something to add, and stay while their menus take the focus.
  const [expanded, setExpanded] = useState(false);

  const [selectedProject, setSelectedProject] = useState(
    projectPath ?? defaultProjectPath ?? projectOptions?.[0]?.value ?? "",
  );

  useEffect(() => {
    if (projectPath) {
      setSelectedProject(projectPath);

      return;
    }

    if (defaultProjectPath) {
      setSelectedProject(defaultProjectPath);

      return;
    }

    if (!selectedProject && projectOptions?.[0]?.value) {
      setSelectedProject(projectOptions[0].value);
    }
  }, [projectPath, defaultProjectPath, projectOptions, selectedProject]);

  const targetProject = projectPath ?? selectedProject;
  const canSubmit = title.trim().length > 0 && targetProject.length > 0 && !create.isPending;

  function chooseType(nextType: IssueType) {
    setType(nextType);

    if (!statusTouched) setStatus(defaultIssueStatus(nextType));
  }

  function submit(event: FormEvent) {
    event.preventDefault();

    if (!canSubmit) return;

    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();

    create.mutate(
      {
        projectPath: targetProject,
        title: trimmedTitle,
        description: trimmedDescription,
        type,
        priority,
        status,
      },
      {
        onSuccess: (created) => {
          setTitle("");
          setDescription("");
          setShowNotes(false);
          setStatusTouched(false);
          toast.success(
            created.status === "evaluating"
              ? `Saved idea “${created.title}”`
              : `Added issue “${created.title}”`,
          );
        },
      },
    );
  }

  return (
    <form
      data-issue-quick-add
      onSubmit={submit}
      onFocus={() => {
        setFocused(true);
        setExpanded(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div data-issue-quick-add-bar>
        <Plus data-issue-quick-add-icon aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          data-issue-quick-add-input
          aria-label="New internal issue title"
          placeholder={placeholder}
          value={title}
          maxLength={500}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              if (title || description) {
                setTitle("");
                setDescription("");
                setShowNotes(false);
              } else {
                setExpanded(false);
                event.currentTarget.blur();
              }
            }
          }}
        />
        {shortcut && !focused && !title && (
          <kbd data-issue-quick-add-kbd aria-hidden="true">
            {shortcut}
          </kbd>
        )}
        <button
          type="submit"
          data-issue-quick-add-submit
          disabled={!canSubmit}
          aria-label="Add issue"
        >
          <span>{create.isPending ? "Saving…" : "Add"}</span>
          <CornerDownLeft aria-hidden="true" />
        </button>
      </div>

      {expanded && (
        <div data-issue-quick-add-controls>
          {!projectPath && projectOptions && projectOptions.length > 0 && (
            <div data-issue-quick-project>
              <SelectField
                label="Target project"
                value={selectedProject}
                options={projectOptions}
                onChange={setSelectedProject}
              />
            </div>
          )}

          <div data-issue-quick-chips role="group" aria-label="Issue type">
            {ISSUE_TYPES.map((candidate) => {
              const meta = ISSUE_TYPE_META[candidate];
              const Icon = meta.icon;

              return (
                <button
                  key={candidate}
                  type="button"
                  data-issue-chip
                  aria-pressed={type === candidate}
                  onClick={() => chooseType(candidate)}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {meta.label}
                </button>
              );
            })}
          </div>

          <div data-issue-quick-chips role="group" aria-label="Issue stage">
            <button
              type="button"
              data-issue-chip
              data-stage="evaluating"
              aria-pressed={status === "evaluating"}
              onClick={() => {
                setStatus("evaluating");
                setStatusTouched(true);
              }}
            >
              To evaluate
            </button>
            <button
              type="button"
              data-issue-chip
              aria-pressed={status !== "evaluating"}
              onClick={() => {
                setStatus("todo");
                setStatusTouched(true);
              }}
            >
              Actionable
            </button>
          </div>

          <div data-issue-quick-chips role="group" aria-label="Issue priority">
            <SelectField
              label="Priority"
              value={priority}
              options={ISSUE_PRIORITIES.map((value) => ({
                value,
                label: `Priority: ${ISSUE_PRIORITY_META[value].label}`,
              }))}
              onChange={(value) => {
                const matched = ISSUE_PRIORITIES.find((entry) => entry === value);

                if (matched) setPriority(matched);
              }}
            />
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={showNotes}
            onClick={() => setShowNotes((value) => !value)}
          >
            <FileText aria-hidden="true" />
            {showNotes ? "Hide description" : "Add description"}
          </Button>
        </div>
      )}

      {showNotes && (
        <Textarea
          aria-label="Issue description"
          placeholder="Optional details, context, or links for yourself and AI agents…"
          value={description}
          maxLength={40_000}
          onChange={(event) => setDescription(event.target.value)}
        />
      )}
    </form>
  );
}
