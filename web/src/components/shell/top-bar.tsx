import { useCanGoBack, useLocation, useRouter } from "@tanstack/react-router";
import { ArrowLeft, Search } from "lucide-react";

import { useSearchDialog } from "../../lib/search-dialog.tsx";
import { Button } from "../ui/button.tsx";
import { Brand } from "./brand.tsx";
import { PrivateSwitch } from "./private-switch.tsx";

/** The phone's header. On a computer the sidebar holds all of this. */
export function TopBar() {
  const search = useSearchDialog();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const item = useLocation({ select: (location) => location.pathname.startsWith("/items/") });

  return (
    <header data-shell-header className="shell-topbar flex shrink-0 items-center gap-2 px-4">
      {item ? (
        <Button
          variant="outline"
          size="icon"
          aria-label="Back"
          onClick={() => {
            if (canGoBack) router.history.back();
            else void router.navigate({ to: "/browse" });
          }}
        >
          <ArrowLeft />
        </Button>
      ) : (
        <Brand />
      )}
      <div className="flex-1" />
      <Button variant="ghost" size="icon" aria-label="Search" onClick={search.open}>
        <Search />
      </Button>
      <PrivateSwitch />
    </header>
  );
}
