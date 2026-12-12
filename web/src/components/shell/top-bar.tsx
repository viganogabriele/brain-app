import type { Meta } from "@brain/shared";
import { useCanGoBack, useLocation, useRouter } from "@tanstack/react-router";
import { ArrowLeft, MessageSquare, Search } from "lucide-react";

import { useChatDock } from "../../lib/chat-dock.tsx";
import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { Button } from "../ui/button.tsx";
import { Brand } from "./brand.tsx";
import { Breadcrumb } from "./breadcrumb.tsx";
import { PrivateSwitch } from "./private-switch.tsx";
import { SyncIndicator } from "./sync-status.tsx";

export function TopBar({ meta }: { meta?: Meta }) {
  const search = useSearchDialog();
  const chat = useChatDock();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const item = useLocation({ select: (location) => location.pathname.startsWith("/items/") });

  return (
    <header
      data-shell-header
      className="shell-topbar flex min-h-16 shrink-0 items-center gap-3 px-4 desk:px-8"
    >
      {item && (
        <button
          type="button"
          aria-label="Back"
          onClick={() => {
            if (canGoBack) {
              router.history.back();
            } else {
              void router.navigate({ to: "/browse" });
            }
          }}
          className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-raised desk:hidden"
        >
          <ArrowLeft className="size-5" />
        </button>
      )}
      <Brand className="desk:hidden" />
      <div className="hidden min-w-0 desk:block">
        <Breadcrumb />
      </div>
      <div className="flex-1" />
      <button
        type="button"
        className="shell-search flex h-11 min-w-11 items-center justify-center gap-3 rounded-full bg-raised px-3 text-sm text-subtle-foreground transition-colors hover:bg-raised-strong hover:text-foreground desk:hidden"
        aria-label="Search"
        onClick={search.open}
      >
        <Search className="size-4" />
        <span className="hidden flex-1 desk:inline">Search your vault</span>
        <span className="hidden rounded-full bg-raised-strong px-2 py-0.5 text-xs text-subtle-foreground desk:inline">
          ⌘K
        </span>
      </button>
      <div className="hidden desk:block">{meta && <SyncIndicator sync={meta.sync} />}</div>
      <PrivateSwitch />
      <div className="hidden desk:block">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Toggle chat pane"
          aria-expanded={chat.isOpen}
          onClick={chat.toggle}
        >
          <MessageSquare />
        </Button>
      </div>
    </header>
  );
}
