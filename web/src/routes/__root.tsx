import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext } from "@tanstack/react-router";

import { AppShell } from "../components/shell/app-shell.tsx";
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
  return (
    <PrivateModeProvider>
      <ThemeProvider>
        <SearchDialogProvider>
          <AppShell />
        </SearchDialogProvider>
      </ThemeProvider>
    </PrivateModeProvider>
  );
}
