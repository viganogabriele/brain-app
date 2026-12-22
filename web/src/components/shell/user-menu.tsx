import { LogOut } from "lucide-react";
import { useRef } from "react";

import { useSessionInfo } from "../../lib/session.ts";
import { Avatar } from "../ui/avatar.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";

/** Who is signed in (AUTH_MODE=oidc) and Sign out. Nothing in the other modes, which have no session. */
export function UserMenu({ compact = false }: { compact?: boolean }) {
  const session = useSessionInfo();
  const form = useRef<HTMLFormElement>(null);
  const user = session.data?.user;

  if (session.data?.mode !== "oidc" || !user) return null;

  const name = user.name ?? user.email ?? "Signed in";

  return (
    <>
      {/* A real form: the browser sends it with its Origin header, which the CSRF check requires. */}
      <form ref={form} method="post" action="/auth/logout" hidden />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Account: ${name}`}
            data-tip={compact ? name : undefined}
            className={
              compact
                ? "flex size-9 shrink-0 items-center justify-center rounded-full"
                : "nav-row flex min-h-11 w-full items-center gap-3 rounded-full px-3 text-left text-sm text-subtle-foreground transition-colors hover:text-foreground desk:min-h-10"
            }
          >
            <Avatar name={name} src={user.picture} size="sm" tone="neutral" />
            {!compact && <span className="min-w-0 flex-1 truncate">{name}</span>}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side={compact ? undefined : "top"}>
          <DropdownMenuLabel>
            <span className="block truncate">{name}</span>
            {user.email && user.email !== name && (
              <span className="block truncate text-xs font-normal text-muted-foreground">
                {user.email}
              </span>
            )}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => form.current?.requestSubmit()}>
            <LogOut /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
