import { keymap } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { ApiRequestError } from "../../lib/api.ts";
import { Hint } from "../ui/hint.tsx";
import { markdown } from "@codemirror/lang-markdown";
import { basicSetup, EditorView } from "codemirror";
import { useCallback, useRef, useState, type ReactNode } from "react";

import { useWriteSource } from "../../lib/ops.ts";
import { Markdown, type MarkdownProps } from "../markdown/markdown.tsx";
import { Button } from "../ui/button.tsx";

const markdownStyle = HighlightStyle.define([
  { tag: tags.heading1, fontSize: "1.4em", fontWeight: "600", color: "var(--foreground)" },
  { tag: tags.heading2, fontSize: "1.2em", fontWeight: "600", color: "var(--foreground)" },
  { tag: tags.strong, fontWeight: "600", color: "var(--foreground)" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: [tags.url, tags.link], color: "var(--primary)" },
  { tag: [tags.meta, tags.processingInstruction], color: "var(--muted-foreground)" },
]);

const editorTheme = EditorView.theme(
  {
    "&": { color: "var(--foreground)", backgroundColor: "var(--card)" },
    ".cm-content": { caretColor: "var(--primary)", minHeight: "320px", padding: "16px 0" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--primary)" },
    ".cm-gutters": {
      color: "var(--muted-foreground)",
      backgroundColor: "var(--card)",
      border: "none",
    },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--muted)" },
    ".cm-selectionBackground, ::selection": { backgroundColor: "var(--accent)" },
    ".cm-scroller": { overflow: "auto", fontFamily: "var(--font-mono)", lineHeight: "1.7" },
  },
  { dark: true },
);

export function SourceEditor({
  item,
  children,
  resolve = () => null,
}: {
  item: { path: string; hash: string; source: string | null; readonly: boolean };
  children?: ReactNode;
  resolve?: MarkdownProps["resolve"];
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [content, setContent] = useState("");

  const draft = useRef<{ content: string; initial: string; hash: string; path: string } | null>(
    null,
  );

  const saveRef = useRef<() => void>(() => {});
  const view = useRef<EditorView | null>(null);
  const write = useWriteSource();
  const button = useRef<HTMLButtonElement>(null);

  const setHost = useCallback((host: HTMLDivElement | null) => {
    view.current?.destroy();
    view.current = null;

    if (!host || !draft.current) return;
    view.current = new EditorView({
      doc: draft.current.content,
      extensions: [
        basicSetup,
        markdown(),
        syntaxHighlighting(markdownStyle),
        keymap.of([
          {
            key: "Mod-s",
            run: () => {
              saveRef.current();

              return true;
            },
          },
        ]),
        EditorView.lineWrapping,
        editorTheme,
        EditorView.contentAttributes.of({ "aria-label": "Markdown source" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && draft.current) {
            draft.current.content = update.state.doc.toString();
            setContent(draft.current.content);
          }
        }),
      ],
      parent: host,
    });
    view.current.focus();
  }, []);

  function close() {
    setOpen(false);
    setPreview(false);
    draft.current = null;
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

  return (
    <div className="min-w-0 space-y-5" data-source-editor>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted-foreground">
          {open ? "Editing Markdown" : "Content"}
        </span>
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
                ? "Include hidden items in visibility settings to safely edit the full source"
                : item.readonly
                  ? "This file is read-only"
                  : "Edit Markdown in this page"
            }
          >
            {" "}
            <Button
              ref={button}
              variant="outline"
              disabled={item.source === null || item.readonly}

              onClick={() => {
                if (item.source === null) return;
                draft.current = {
                  path: item.path,
                  hash: item.hash,
                  content: item.source,
                  initial: item.source,
                };
                write.reset();
                setContent(item.source);
                setPreview(false);
                setOpen(true);
              }}
            >
              Edit source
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
            <div ref={setHost} className="min-w-0 overflow-hidden rounded-lg border" />
          )}
          <p className="text-xs text-muted-foreground">
            Markdown: # heading · **bold** · - list · [[linked note]]
          </p>
          <p role="status" className="text-sm text-muted-foreground">
            {write.isError
              ? write.error instanceof ApiRequestError && write.error.status === 409
                ? "The file changed elsewhere. Copy your draft, then cancel to load the latest version."
                : "Could not save. Your draft is still here; try again."
              : dirty
                ? "Unsaved changes · Save with ⌘S / Ctrl+S"
                : "No unsaved changes"}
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
