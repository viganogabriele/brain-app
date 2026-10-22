import { keymap } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { markdown } from "@codemirror/lang-markdown";
import { basicSetup, EditorView } from "codemirror";
import { useCallback, useRef } from "react";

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
    "&": { color: "var(--foreground)", backgroundColor: "var(--raised)" },
    ".cm-content": { caretColor: "var(--primary)", minHeight: "320px", padding: "16px 0" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--primary)" },
    ".cm-gutters": {
      color: "var(--muted-foreground)",
      backgroundColor: "var(--raised)",
      border: "none",
    },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--muted)" },
    ".cm-selectionBackground, ::selection": { backgroundColor: "var(--accent)" },
    ".cm-scroller": { overflow: "auto", fontFamily: "var(--font-mono)", lineHeight: "1.7" },
  },
  { dark: true },
);

export default function CodeEditor({
  content,
  onSave,
  onChange,
}: {
  content: string;
  onSave: () => void;
  onChange: (value: string) => void;
}) {
  const props = useRef({ content, onSave, onChange });
  props.current = { content, onSave, onChange };

  const setHost = useCallback((host: HTMLDivElement | null) => {
    if (!host) return undefined;

    const view = new EditorView({
      doc: props.current.content,
      extensions: [
        basicSetup,
        markdown(),
        syntaxHighlighting(markdownStyle),
        keymap.of([
          {
            key: "Mod-s",
            run: () => {
              props.current.onSave();

              return true;
            },
          },
        ]),
        EditorView.lineWrapping,
        editorTheme,
        EditorView.contentAttributes.of({ "aria-label": "Markdown source" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) props.current.onChange(update.state.doc.toString());
        }),
      ],
      parent: host,
    });

    view.focus();

    return () => view.destroy();
  }, []);

  return (
    <div ref={setHost} className="min-w-0 overflow-hidden rounded-2xl border border-transparent" />
  );
}
