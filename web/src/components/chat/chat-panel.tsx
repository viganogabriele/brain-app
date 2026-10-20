import { useChatDock } from "../../lib/chat-dock.tsx";
import { Textarea } from "../ui/textarea.tsx";

export function ChatPanel() {
  const { draft, attachments } = useChatDock();

  return (
    <section aria-label="Chat" className="flex h-full min-h-64 flex-col gap-4 p-4">
      <h1 className="text-lg font-semibold">Chat</h1>
      <p className="flex-1 text-sm text-muted-foreground">
        Chat will be available in the next phase. Your draft is ready below.
      </p>
      {attachments.length > 0 && (
        <ul aria-label="Attachments" className="space-y-2 font-mono text-sm">
          {attachments.map((path) => (
            <li key={path} className="break-all rounded-md border p-2">
              {path}
            </li>
          ))}
        </ul>
      )}
      <label htmlFor="chat-draft" className="text-sm">
        Draft
      </label>
      <Textarea id="chat-draft" value={draft} readOnly placeholder="Ask about your vault…" />
    </section>
  );
}
