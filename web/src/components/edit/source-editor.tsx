import { markdown } from "@codemirror/lang-markdown";
import { basicSetup, EditorView } from "codemirror";
import { useCallback, useRef, useState } from "react";

import { useWriteSource } from "../../lib/ops.ts";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";

const darkTheme = EditorView.theme(
  {
    "&": { color: "var(--foreground)", backgroundColor: "var(--background)" },
    ".cm-content": { caretColor: "var(--primary)" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--primary)" },
    ".cm-gutters": { color: "var(--muted-foreground)", backgroundColor: "var(--card)" },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--muted)" },
    ".cm-selectionBackground, ::selection": { backgroundColor: "var(--accent)" },
  },
  { dark: true },
);

export function SourceEditor({
  item,
}: {
  item: { path: string; hash: string; source: string | null; readonly: boolean };
}) {
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState(item.source ?? "");
  const contentRef = useRef(content);
  const opening = useRef<{ source: string; hash: string; path: string } | null>(null);
  const view = useRef<EditorView | null>(null);
  const write = useWriteSource();

  const setHost = useCallback(
    (host: HTMLDivElement | null) => {
      view.current?.destroy();
      view.current = null;

      if (!host || !open || !opening.current) return;

      view.current = new EditorView({
        doc: opening.current.source,
        extensions: [
          basicSetup,
          markdown(),
          darkTheme,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const next = update.state.doc.toString();
              contentRef.current = next;
              setContent(next);
            }
          }),
        ],
        parent: host,
      });
    },
    [open],
  );

  function cancel() {
    setContent(item.source ?? "");
    contentRef.current = item.source ?? "";
    opening.current = null;
    setOpen(false);
  }

  function save() {
    const started = opening.current;

    if (!started || write.isPending) return;

    write.mutate(
      { path: started.path, content: contentRef.current, baseHash: started.hash },
      {
        onSuccess: () => {
          opening.current = null;
          setOpen(false);
        },
      },
    );
  }

  return (
    <>
      <span className="hidden lg:inline-flex">
        <Button
          variant="ghost"
          disabled={item.source === null || item.readonly}
          onClick={() => {
            if (item.source === null) return;

            const draft = { source: item.source, hash: item.hash, path: item.path };
            opening.current = draft;
            contentRef.current = draft.source;
            setContent(draft.source);
            setOpen(true);
          }}
        >
          Edit source
        </Button>
      </span>
      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : cancel())}>
        <DialogContent>
          <div className="hidden space-y-4 lg:block">
            <DialogHeader>
              <DialogTitle>Edit source</DialogTitle>
              <DialogDescription>{item.path}</DialogDescription>
            </DialogHeader>
            <div
              ref={setHost}
              className="min-h-96 overflow-auto rounded-md border bg-card font-mono text-sm"
            />
            <p role="status" className="text-sm text-muted-foreground">
              {write.isPending ? "Saving…" : ""}
            </p>
            <DialogFooter>
              <Button variant="outline" disabled={write.isPending} onClick={cancel}>
                Cancel
              </Button>
              <Button disabled={write.isPending} onClick={save}>
                {write.isPending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
