import type { Meta } from "@brain/shared";
import { Link, useCanGoBack, useLocation, useRouter } from "@tanstack/react-router";
import { ArrowLeft, MessageSquare, Search } from "lucide-react";

import { useChatDock } from "../../lib/chat-dock.tsx";
import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { Button } from "../ui/button.tsx";
import { Breadcrumb } from "./breadcrumb.tsx";
import { PrivateLock } from "./private-switch.tsx";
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
      className="flex min-h-13 shrink-0 items-center gap-2.5 border-b px-3 md:px-4"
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
          className="flex min-h-11 min-w-11 items-center justify-center md:hidden"
        >
          <ArrowLeft className="size-5" />
        </button>
      )}
      <Link
        to="/"
        activeOptions={{ exact: true }}
        className="mr-4 flex min-h-11 items-center gap-2 font-semibold"
      >
        <span className="text-primary">◆</span>brain
      </Link>
      <div className="hidden min-w-0 md:block">
        <Breadcrumb />
      </div>
      <div className="flex-1" />
      <button
        type="button"
        className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border bg-muted px-2.5 text-sm text-subtle-foreground hover:text-foreground md:min-w-52 md:justify-start"
        aria-label="Search"
        onClick={search.open}
      >
        <Search />
        <span className="hidden flex-1 md:inline">Search your vault</span>
        <span className="hidden rounded border px-1.5 py-0.5 font-mono text-xs text-muted-foreground md:inline">
          ⌘K
        </span>
      </button>
      <div className="hidden md:block">{meta && <SyncIndicator sync={meta.sync} />}</div>
      <div className="hidden md:block">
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
      <div className="md:hidden">
        <PrivateLock />
      </div>
    </header>
  );
}
