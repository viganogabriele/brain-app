import "./shell.css";

import { Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import { useSpotlight } from "../../lib/cockpit.tsx";
import { Ambient } from "./ambient.tsx";
import { useMeta } from "../../lib/queries.ts";
import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { useSSE, type EventSourceFactory } from "../../lib/sse.ts";
import { DESKTOP_SHELL, useKeyboardInset } from "../../lib/viewport.ts";
import { SearchDialog } from "../search/search-dialog.tsx";
import { LoadError, PageSkeleton, layoutFor } from "./page-state.tsx";
import { BottomTabs, LeftNav } from "./navigation.tsx";
import { ConflictBanner } from "./sync-status.tsx";
import { Shortcuts } from "./shortcuts.tsx";
import { HubTabs } from "./hubs.tsx";
import { NewTaskProvider } from "./new-task.tsx";
import { TopBar } from "./top-bar.tsx";
import { StudyWatcher } from "./study-watcher.tsx";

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

export function AppShell({ eventSourceFactory }: { eventSourceFactory?: EventSourceFactory }) {
  useSSE(eventSourceFactory);
  useSpotlight();
  useKeyboardInset();
  const navigate = useNavigate();
  const meta = useMeta();
  const search = useSearchDialog();
  const pathname = useLocation({ select: (location) => location.pathname });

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

      if (event.key === ",") {
        event.preventDefault();
        void navigate({ to: "/customize" });
      }
    };

    window.addEventListener("keydown", keydown);

    return () => window.removeEventListener("keydown", keydown);
  }, [search, navigate]);

  return (
    <NewTaskProvider>
      <div className="shell-layout flex h-dvh overflow-hidden">
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <Ambient />
        {desktop && <LeftNav meta={meta.data} loading={meta.isPending} />}
        <div className="shell-workspace flex min-w-0 flex-1 flex-col">
          {!desktop && <TopBar />}
          {meta.data && <ConflictBanner sync={meta.data.sync} />}
          <HubTabs />
          <div className="shell-content min-h-0 min-w-0 flex-1">
            <MetaState>
              <main
                key={pathname}
                id="main"
                tabIndex={-1}
                className="app-main h-full overflow-auto"
              >
                <div className="route-enter">
                  <Outlet />
                </div>
              </main>
            </MetaState>
          </div>
          {!desktop && <BottomTabs />}
        </div>
        <SearchDialog />
        <Shortcuts />
        <StudyWatcher />
      </div>
    </NewTaskProvider>
  );
}
