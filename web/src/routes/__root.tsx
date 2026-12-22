import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, type ErrorComponentProps } from "@tanstack/react-router";

import { AppShell } from "../components/shell/app-shell.tsx";
import { AppTip } from "../components/ui/app-tip.tsx";
import { ThemeProvider } from "../lib/cockpit.tsx";
import { PrivateModeProvider } from "../lib/private-mode.tsx";
import { SearchDialogProvider } from "../lib/search-dialog.tsx";

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  errorComponent: RootError,
});

function RootError({ error, reset }: ErrorComponentProps) {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 p-6">
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="text-sm opacity-80">
        {error instanceof Error ? error.message : "An unexpected error occurred."}
      </p>
      <div>
        <button
          type="button"
          className="rounded-md border px-3 py-1.5 text-sm font-medium"
          onClick={() => reset()}
        >
          Try again
        </button>
      </div>
    </main>
  );
}

function RootLayout() {
  return (
    <PrivateModeProvider>
      <ThemeProvider>
        <SearchDialogProvider>
          <AppShell />
          <AppTip />
        </SearchDialogProvider>
      </ThemeProvider>
    </PrivateModeProvider>
  );
}
