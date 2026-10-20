import type { Message } from "@brain/shared";

const RECENT_MESSAGES = 20;

/** Seeds a provider that has no session for the thread: recent history, then the new message. */
export function seedPrompt(history: Message[], text: string): string {
  const lines = history
    .slice(-RECENT_MESSAGES)
    .map((message) => `${message.role === "user" ? "User" : "Assistant"}: ${message.text}`);

  return [
    "Earlier in this conversation:",
    ...lines,
    "",
    "Continue the conversation. The user's new message:",
    text,
  ].join("\n");
}
