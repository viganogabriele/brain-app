import { SessionInfoSchema, type SessionInfo } from "@brain/shared";
import { useQuery } from "@tanstack/react-query";

/** Codes the server answers with when there is no valid session (AUTH_MODE=oidc). */
export const SIGN_IN_CODES = new Set(["unauthenticated", "session-expired"]);

/** The sign-in URL that brings the browser back to where it is now (a relative path only). */
export function signInUrl(location: Pick<Location, "pathname" | "search" | "hash">): string {
  const back = `${location.pathname}${location.search}${location.hash}`;
  const safe = back.startsWith("/") && !back.startsWith("//") ? back : "/";

  return `/auth/login?returnTo=${encodeURIComponent(safe)}`;
}

let leaving = false;

/** Sends the browser to sign in once, whatever number of requests found the session gone. */
export function signInAgain(): void {
  if (leaving) return;
  leaving = true;
  window.location.assign(signInUrl(window.location));
}

export async function fetchSession(request: typeof fetch = fetch): Promise<SessionInfo | null> {
  const response = await request("/api/session", { headers: { Accept: "application/json" } });

  if (response.status === 401) return null;

  if (!response.ok) throw new Error(`Session check failed: ${response.status}`);

  return SessionInfoSchema.parse(await response.json());
}

export function useSessionInfo() {
  return useQuery({
    queryKey: ["session"],
    queryFn: () => fetchSession(),
    staleTime: 5 * 60_000,
  });
}
