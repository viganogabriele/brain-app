import { markdown } from "@codemirror/lang-markdown";
import { basicSetup, EditorView } from "codemirror";
import { useCallback, useRef, useState, type ReactNode } from "react";

import { useWriteSource } from "../../lib/ops.ts";
import { Button } from "../ui/button.tsx";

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
}: {
  item: { path: string; hash: string; source: string | null; readonly: boolean };
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const draft = useRef<{ content: string; hash: string; path: string } | null>(null);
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
        EditorView.lineWrapping,
        editorTheme,
        EditorView.contentAttributes.of({ "aria-label": "Markdown source" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && draft.current)
            draft.current.content = update.state.doc.toString();
        }),
      ],
      parent: host,
    });
    view.current.focus();
  }, []);

  function close() {
    setOpen(false);
    draft.current = null;
    button.current?.focus();
  }

  function save() {
    if (!draft.current || write.isPending) return;
    write.mutate(
      { path: draft.current.path, content: draft.current.content, baseHash: draft.current.hash },
      { onSuccess: close },
    );
  }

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
            <Button disabled={write.isPending} onClick={save}>
              {write.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        ) : (
          <Button
            ref={button}
            variant="outline"
            disabled={item.source === null || item.readonly}
            title={
              item.source === null
                ? "Show private content to safely edit the full source"
                : undefined
            }
            onClick={() => {
              if (item.source === null) return;
              draft.current = { path: item.path, hash: item.hash, content: item.source };
              setOpen(true);
            }}
          >
            Edit source
          </Button>
        )}
      </div>
      {open ? (
        <>
          <div ref={setHost} className="min-w-0 overflow-hidden rounded-lg border" />
          <p role="status" className="text-sm text-muted-foreground">
            {write.isError
              ? "Could not save. Your draft is still here; try again."
              : "Changes are saved only when you click Save."}
          </p>
        </>
      ) : (
        children
      )}
    </div>
  );
}
