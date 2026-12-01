import {
  CalendarDays,
  History,
  MessageSquare,
  Plus,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";

import { useChatDock } from "../../lib/chat-dock.tsx";
import { useMeta } from "../../lib/queries.ts";

interface Suggestion {
  icon: LucideIcon;
  label: string;
  prompt: string;
}

/** Starting points built from the vault itself: its collections, problems and agenda. */
export function ChatWelcome() {
  const meta = useMeta();
  const dock = useChatDock();
  const data = meta.data;

  if (data && !data.agent.enabled)
    return (
      <div data-chat-welcome role="status">
        <span data-chat-welcome-icon>
          <MessageSquare aria-hidden="true" className="size-5" />
        </span>
        <h2>Chat is turned off</h2>
        <p>
          No agent provider is configured. Set <code>AGENT_PROVIDERS</code> and sign in to Claude
          Code or Codex on this machine to ask questions and make changes from here.
        </p>
      </div>
    );

  const creatable = data?.collections.find(
    (collection) => collection.template !== null && !collection.doneField,
  );

  const dated = data?.collections.some((collection) =>
    collection.fields.some((field) => field.agenda),
  );

  const suggestions: Suggestion[] = [
    ...(dated
      ? [
          {
            icon: CalendarDays,
            label: "What is coming up this week?",
            prompt: "What is coming up in the next seven days, and what should I prepare?",
          },
        ]
      : []),
    {
      icon: History,
      label: "Summarise recent changes",
      prompt: "Summarise what changed in the vault over the last week.",
    },
    ...(data && data.problemCount > 0
      ? [
          {
            icon: TriangleAlert,
            label: `Fix ${data.problemCount} ${data.problemCount === 1 ? "problem" : "problems"}`,
            prompt:
              "Look at the current problems in the vault and fix the ones that are safe to fix.",
          },
        ]
      : []),
    ...(creatable
      ? [
          {
            icon: Plus,
            label: `Add to ${creatable.label}`,
            prompt: `Add a new item to ${creatable.label}: `,
          },
        ]
      : []),
  ];

  return (
    <div data-chat-welcome>
      <span data-chat-welcome-icon>
        <MessageSquare aria-hidden="true" className="size-5" />
      </span>
      <h2>Ask your vault</h2>
      <p>
        Answers come from your notes. Every change is a git commit you can undo, and edits that need
        a closer look wait for your review.
      </p>
      <ul aria-label="Suggestions" data-chat-suggestions>
        {suggestions.map((suggestion) => (
          <li key={suggestion.label}>
            <button
              type="button"
              onClick={() => {
                dock.prefill(suggestion.prompt, dock.attachments);
                document.getElementById("chat-draft")?.focus();
              }}
            >
              <suggestion.icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">{suggestion.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
