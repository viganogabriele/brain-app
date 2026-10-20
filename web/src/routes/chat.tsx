import { createFileRoute } from "@tanstack/react-router";

import { ChatPanel } from "../components/chat/chat-panel.tsx";

export const Route = createFileRoute("/chat")({ component: ChatPanel });
