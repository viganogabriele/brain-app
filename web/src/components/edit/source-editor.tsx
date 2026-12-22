import "./edit.css";
import { FileCode2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiRequestError } from "../../lib/api.ts";
import { Hint } from "../ui/hint.tsx";
import { lazy, Suspense, useRef, useState, type ReactNode } from "react";

import { useWriteSource } from "../../lib/ops.ts";
import { Markdown, type MarkdownProps } from "../markdown/markdown.tsx";
import { Button } from "../ui/button.tsx";

interface SourceDraft {
  content: string;
  initial: string;
  hash: string;
  path: string;
}

const CodeEditor = lazy(() => import("./code-editor.tsx"));

export function SourceEditor({
  item,
  children,
  label,
  resolve = () => null,
}: {
  item: { path: string; hash: string; source: string | null; readonly: boolean };
  children?: ReactNode;
  label?: ReactNode;
  resolve?: MarkdownProps["resolve"];
}) {
  const client = useQueryClient();
  const draftKey = ["source-draft", item.path];
  const saved = client.getQueryData<SourceDraft>(draftKey);
  const [open, setOpen] = useState(Boolean(saved));
  const [preview, setPreview] = useState(false);
  const [content, setContent] = useState(saved?.content ?? "");

  const draft = useRef<SourceDraft | null>(saved ?? null);

  const saveRef = useRef<() => void>(() => {});
  const write = useWriteSource();
  const button = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    setPreview(false);
    draft.current = null;
    client.removeQueries({ queryKey: draftKey, exact: true });
    button.current?.focus();
  }

  function save() {
    if (!draft.current || write.isPending || draft.current.content === draft.current.initial)
      return;
    write.mutate(
      { path: draft.current.path, content: draft.current.content, baseHash: draft.current.hash },
      { onSuccess: close },
    );
  }

  saveRef.current = save;
  const dirty = content !== draft.current?.initial;
  // With nothing to head the row, the button sits in the corner and the text starts beside it.
  const floating = !open && !label;

  return (
    <div className={floating ? "min-w-0" : "min-w-0 space-y-5"} data-source-editor>
      <div
        className={
          floating ? "float-right pl-4" : "flex flex-wrap items-center justify-between gap-3"
        }
      >
        {!floating && (
          <div className="min-w-0 text-sm font-medium text-subtle-foreground">{label}</div>
        )}
        {open ? (
          <div className="flex gap-2">
            <Button variant="ghost" disabled={write.isPending} onClick={close}>
              Cancel
            </Button>
            <Button disabled={write.isPending || !dirty} onClick={save}>
              {write.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        ) : (
          <Hint
            text={
              item.source === null
                ? "Show private files to edit the full source"
                : item.readonly
                  ? "This file is read-only"
                  : "Edit Markdown in this page"
            }
          >
            {" "}
            <Button
              ref={button}
              variant="ghost"
              size="icon-sm"
              aria-label="Edit source"
              disabled={item.source === null || item.readonly}

              onClick={() => {
                if (item.source === null) return;
                draft.current = {
                  path: item.path,
                  hash: item.hash,
                  content: item.source,
                  initial: item.source,
                };
                client.setQueryData(draftKey, draft.current);
                write.reset();
                setContent(item.source);
                setPreview(false);
                setOpen(true);
              }}
            >
              <FileCode2 aria-hidden="true" />
            </Button>
          </Hint>
        )}
      </div>
      {open ? (
        <>
          <div className="section-toolbar">
            <div className="segmented-control" aria-label="Markdown editor view">
              <Button
                type="button"
                variant="ghost"
                aria-pressed={!preview}
                onClick={() => setPreview(false)}
              >
                Source
              </Button>
              <Button
                type="button"
                variant="ghost"
                aria-pressed={preview}
                onClick={() => setPreview(true)}
              >
                Preview
              </Button>
            </div>
            <span className="text-xs text-muted-foreground">
              {content.trim() ? content.trim().split(/\s+/).length : 0} words
            </span>
          </div>
          {preview ? (
            <div className="editor-preview">
              <Markdown
                text={content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")}
                resolve={resolve}
              />
            </div>
          ) : (
            <Suspense fallback={<p role="status">Loading editor…</p>}>
              <CodeEditor
                content={content}
                onSave={() => saveRef.current()}
                onChange={(value) => {
                  if (draft.current) {
                    draft.current = { ...draft.current, content: value };
                    client.setQueryData(draftKey, draft.current);
                  }

                  setContent(value);
                }}
              />
            </Suspense>
          )}
          <p role="status" className="text-sm text-muted-foreground empty:hidden">
            {write.isError
              ? write.error instanceof ApiRequestError && write.error.status === 409
                ? "The file changed elsewhere. Copy your draft, then cancel to load the latest version."
                : "Could not save. Your draft is still here; try again."
              : ""}
          </p>
          {write.isError && (
            <Button variant="outline" onClick={() => void navigator.clipboard.writeText(content)}>
              Copy draft
            </Button>
          )}
        </>
      ) : (
        children
      )}
    </div>
  );
}
