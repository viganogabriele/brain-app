import { createContext, useContext, useState, type ReactNode } from "react";

interface ChatDock {
  draft: string;
  attachments: string[];
  isOpen: boolean;
  prefill: (text: string, attachments?: string[]) => void;
  setAttachments: (paths: string[]) => void;
  open: () => void;
  close: () => void;
  toggle: () => void;
}

const ChatDockContext = createContext<ChatDock | null>(null);

export function ChatDockProvider({
  children,
  onPrefill,
}: {
  children: ReactNode;
  onPrefill?: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);

  const [isOpen, setOpen] = useState(
    () => window.matchMedia?.("(min-width: 1024px)").matches ?? true,
  );

  return (
    <ChatDockContext.Provider
      value={{
        draft,
        attachments,
        isOpen,
        setAttachments,
        prefill(text, paths = []) {
          setDraft(text);
          setAttachments(paths);
          setOpen(true);
          onPrefill?.();
        },
        open: () => setOpen(true),
        close: () => setOpen(false),
        toggle: () => setOpen((value) => !value),
      }}
    >
      {children}
    </ChatDockContext.Provider>
  );
}

export function useChatDock(): ChatDock {
  const context = useContext(ChatDockContext);

  if (!context) {
    throw new Error("ChatDockProvider is required");
  }

  return context;
}
