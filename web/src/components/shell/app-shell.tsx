import { useChatEvents } from "../../lib/chat.ts";
import { ScrollArea } from "../ui/scroll-area.tsx";
import "./shell.css";

import { Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { Maximize2, Minimize2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useChatDock } from "../../lib/chat-dock.tsx";
import { useSpotlight } from "../../lib/cockpit.tsx";
import { Ambient } from "./ambient.tsx";
import { useMeta } from "../../lib/queries.ts";
import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { useSSE, type EventSourceFactory } from "../../lib/sse.ts";
import { DESKTOP_SHELL, useKeyboardInset } from "../../lib/viewport.ts";
import { ChatPanel } from "../chat/chat-panel.tsx";
import { SearchDialog } from "../search/search-dialog.tsx";
import { Button } from "../ui/button.tsx";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../ui/resizable.tsx";
import { LoadError, PageSkeleton, layoutFor } from "./page-state.tsx";
import { BottomTabs, LeftNav } from "./navigation.tsx";
import { ConflictBanner } from "./sync-status.tsx";
import { Shortcuts } from "./shortcuts.tsx";
import { TopBar } from "./top-bar.tsx";

export function MetaState({ children }: { children: ReactNode }) {
  const meta = useMeta();
  const pathname = useLocation({ select: (location) => location.pathname });

  if (meta.isPending) return <PageSkeleton layout={layoutFor(pathname)} />;

  if (meta.isError)
    return (
      <LoadError
        error={meta.error}
        retry={() => {
          void meta.refetch();
        }}
      />
    );

  return children;
}

function ChatPane() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const chat = useChatDock();
  const [expanded, setExpanded] = useState(false);
  const fullWidth = expanded && chat.isOpen;
  const pane = useRef<HTMLElement>(null);

  // Opening the pane (⌘J, a button) puts the caret in the composer, unless focus is already inside.
  useEffect(() => {
    if (!chat.isOpen) return undefined;

    const frame = requestAnimationFrame(() => {
      if (pane.current?.contains(document.activeElement)) return;
      pane.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    });

    return () => cancelAnimationFrame(frame);
  }, [chat.isOpen]);

  return (
    <ResizablePanelGroup orientation="horizontal">
      {!fullWidth && (
        <ResizablePanel id="main" defaultSize="70%" minSize="30%">
          <main key={pathname} id="main" tabIndex={-1} className="app-main h-full overflow-hidden">
            <ScrollArea>
              <div className="route-enter">
                <Outlet />
              </div>
            </ScrollArea>
          </main>
        </ResizablePanel>
      )}
      {chat.isOpen && (
        <>
          {!fullWidth && <ResizableHandle withHandle />}
          <ResizablePanel id="chat" defaultSize="30%" minSize="20%">
            <aside
              ref={pane}
              aria-label="Chat pane"
              className="shell-chat flex h-full flex-col overflow-hidden rounded-3xl border bg-card shadow-card"
            >
              <ChatPanel
                headerActions={
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={expanded ? "Restore chat pane" : "Expand chat pane"}
                      onClick={() => setExpanded(!expanded)}
                    >
                      {expanded ? <Minimize2 /> : <Maximize2 />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Close chat pane"
                      onClick={() => {
                        setExpanded(false);
                        chat.close();
                      }}
                    >
                      <X />
                    </Button>
                  </div>
                }
              />
            </aside>
          </ResizablePanel>
        </>
      )}
    </ResizablePanelGroup>
  );
}

export function AppShell({ eventSourceFactory }: { eventSourceFactory?: EventSourceFactory }) {
  useSSE(eventSourceFactory);
  useChatEvents();
  useSpotlight();
  useKeyboardInset();
  const navigate = useNavigate();
  const meta = useMeta();
  const chat = useChatDock();
  const search = useSearchDialog();
  const pathname = useLocation({ select: (location) => location.pathname });
  const chatRoute = pathname === "/chat";

  const [desktop, setDesktop] = useState(() => window.matchMedia?.(DESKTOP_SHELL).matches ?? true);

  useEffect(() => {
    const media = window.matchMedia?.(DESKTOP_SHELL);

    const change = () => setDesktop(media.matches);
    media?.addEventListener("change", change);

    return () => media?.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) {
        return;
      }

      if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        search.open();
      }

      if (event.key.toLowerCase() === "j") {
        event.preventDefault();
        chat.toggle();
      }

      if (event.key === ",") {
        event.preventDefault();
        void navigate({ to: "/customize" });
      }
    };

    window.addEventListener("keydown", keydown);

    return () => window.removeEventListener("keydown", keydown);
  }, [chat, search, navigate]);

  return (
    <div className="shell-layout flex h-dvh overflow-hidden">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Ambient />
      {desktop && <LeftNav meta={meta.data} loading={meta.isPending} />}
      <div className="shell-workspace flex min-w-0 flex-1 flex-col">
        <TopBar meta={meta.data} />
        {meta.data && <ConflictBanner sync={meta.data.sync} />}
        <div className="shell-content min-h-0 min-w-0 flex-1">
          <MetaState>
            {desktop && !chatRoute ? (
              <ChatPane />
            ) : (
              <main
                key={pathname}
                id="main"
                tabIndex={-1}
                className="app-main h-full overflow-hidden"
              >
                {chatRoute ? (
                  <Outlet />
                ) : (
                  <ScrollArea>
                    <div className="route-enter">
                      <Outlet />
                    </div>
                  </ScrollArea>
                )}
              </main>
            )}
          </MetaState>
        </div>
        <BottomTabs />
      </div>
      <SearchDialog />
      <Shortcuts />
    </div>
  );
}
