import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, useNavigate } from "@tanstack/react-router";

import { AppShell } from "../components/shell/app-shell.tsx";
import { isPhoneShell } from "../lib/viewport.ts";
import { ChatDockProvider } from "../lib/chat-dock.tsx";
import { ThemeProvider } from "../lib/cockpit.tsx";
import { PrivateModeProvider } from "../lib/private-mode.tsx";
import { SearchDialogProvider } from "../lib/search-dialog.tsx";

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
});

function RootLayout() {
  const navigate = useNavigate();

  return (
    <PrivateModeProvider>
      <ThemeProvider>
        <ChatDockProvider
          onPrefill={() => {
            if (isPhoneShell()) {
              void navigate({ to: "/chat" });
            }
          }}
        >
          <SearchDialogProvider>
            <AppShell />
          </SearchDialogProvider>
        </ChatDockProvider>
      </ThemeProvider>
    </PrivateModeProvider>
  );
}
