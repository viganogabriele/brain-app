import { DESKTOP_SHELL } from "../../lib/viewport.ts";
import { ModelChoiceSchema } from "@brain/shared";
import { SelectField } from "../ui/select-field.tsx";
import type { ModelChoice, Run } from "@brain/shared";
import { Mic, Square, ArrowUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useChatDock } from "../../lib/chat-dock.tsx";
import { useRunAction } from "../../lib/chat.ts";
import { ChatButton } from "./chat-button.tsx";
import { Textarea } from "../ui/textarea.tsx";

interface Recognition {
  start(): void;
  abort(): void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  addEventListener(type: "error", listener: () => void): void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  }
}

export function Composer({
  model,
  active,
  pending,
  onSend,
  onModel,
  modelOptions = [],
  visible,
}: {
  model: ModelChoice;
  active: Run | undefined;
  pending: boolean;
  onSend: () => void;
  onModel: (model: ModelChoice) => void;
  modelOptions?: { value: string; label: string; group?: string }[];
  visible: boolean;
}) {
  const dock = useChatDock();
  const draftRef = useRef(dock);
  draftRef.current = dock;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const recognition = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const stop = useRunAction();
  const Speech = window.SpeechRecognition ?? window.webkitSpeechRecognition;

  useEffect(() => {
    const input = textarea.current;

    if (input) {
      input.rows = 1;
      const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight) || 24;
      input.rows = Math.min(10, Math.max(1, Math.ceil((input.scrollHeight - 16) / lineHeight)));
    }
  }, [dock.draft]);

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      const target = event.target;

      if (
        !visible ||
        event.key !== "/" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.defaultPrevented ||
        (target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.closest(
              "input, textarea, select, [role=dialog], [role=alertdialog], [role=menu], [role=listbox]",
            )))
      )
        return;
      event.preventDefault();
      textarea.current?.focus();
    };

    window.addEventListener("keydown", focus);

    return () => window.removeEventListener("keydown", focus);
  }, [visible]);

  useEffect(() => () => recognition.current?.abort(), []);

  function dictate() {
    if (!Speech) return;

    if (listening) {
      recognition.current?.abort();
      setListening(false);

      return;
    }

    const session = new Speech();
    recognition.current = session;
    session.onresult = (event) => {
      const transcript = Array.from(event.results, (result) => result[0]?.transcript ?? "").join(
        " ",
      );

      const current = draftRef.current;
      current.prefill(
        `${current.draft}${current.draft ? " " : ""}${transcript}`,
        current.attachments,
      );
    };

    session.onend = () => setListening(false);
    session.addEventListener("error", () => {
      setListening(false);
      setSpeechError("Dictation could not start. Try again.");
    });

    try {
      session.start();
      setSpeechError(null);
      setListening(true);
    } catch {
      setSpeechError("Dictation could not start. Try again.");
    }
  }

  return (
    <form
      data-slot="composer"
      className="space-y-2 rounded-3xl border border-input bg-card p-3 shadow-card transition-colors focus-within:border-ring/50"
      onSubmit={(event) => {
        event.preventDefault();

        if (!pending && !active && dock.draft.trim()) onSend();
      }}
    >
      {dock.attachments.length > 0 && (
        <ul aria-label="Attachments" className="flex flex-wrap gap-2">
          {dock.attachments.map((path) => (
            <li key={path} className="flex min-w-0 items-center rounded-md bg-muted pl-2 text-xs">
              <span className="break-all font-mono">{path}</span>
              <ChatButton
                type="button"

                aria-label={`Remove ${path}`}
                onClick={() =>
                  dock.setAttachments(dock.attachments.filter((entry) => entry !== path))
                }
              >
                <X />
              </ChatButton>
            </li>
          ))}
        </ul>
      )}
      <label htmlFor="chat-draft" className="sr-only">
        Draft
      </label>
      <Textarea
        ref={textarea}
        id="chat-draft"
        variant="composer"
        value={dock.draft}
        rows={1}
        placeholder="Ask about your vault…"
        onChange={(event) => dock.setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing &&
            (window.matchMedia?.(DESKTOP_SHELL).matches ?? true)
          ) {
            event.preventDefault();

            if (!pending && !active && dock.draft.trim()) onSend();
          }
        }}
      />
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 max-w-64">
          <SelectField
            label="Chat model"
            value={model}
            options={
              modelOptions.some((option) => option.value === model)
                ? modelOptions
                : [{ value: model, label: fallbackModelLabel(model) }, ...modelOptions]
            }
            disabled={pending || Boolean(active)}
            onChange={(value) => onModel(ModelChoiceSchema.parse(value))}
          />
        </div>
        <div className="hidden sm:block sm:flex-1" />
        {Speech && (
          <ChatButton
            type="button"

            size="icon"
            aria-label={listening ? "Stop dictation" : "Dictate message"}
            aria-pressed={listening}
            onClick={dictate}
          >
            <Mic />
          </ChatButton>
        )}
        {active ? (
          <ChatButton
            type="button"

            disabled={stop.isPending}
            onClick={() => stop.mutate({ id: active.id, action: "stop" })}
          >
            <Square />
            Stop
          </ChatButton>
        ) : (
          <ChatButton
            primary
            size="icon"
            aria-label="Send"
            type="submit"
            disabled={pending || !dock.draft.trim()}
          >
            <ArrowUp />
          </ChatButton>
        )}
      </div>
      {(stop.error || speechError) && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 text-sm text-destructive"
        >
          <span>{stop.error?.message ?? speechError}</span>
          <ChatButton
            type="button"
            aria-label="Dismiss error"
            size="icon-sm"
            variant="ghost"
            onClick={() => {
              setSpeechError(null);
              stop.reset();
            }}
          >
            <X aria-hidden="true" />
          </ChatButton>
        </div>
      )}
    </form>
  );
}

/** A thread can keep a model that is no longer listed (an older version, a removed provider). */
function fallbackModelLabel(model: string) {
  if (model === "default") return "Configured model";

  if (model === "deep") return "Configured deep model";

  if (model === "codex") return "Codex default";

  return model.replace(/^(?:claude|codex):/, "");
}
