import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, MiddlewareHandler } from "hono";
import { apiError } from "./errors.ts";

const LOGIN_HEADER = "Tailscale-User-Login";

function connectionAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}

export function isLoopback(address: string | undefined): boolean {
  if (address === undefined) return false;

  const plain = address.startsWith("::ffff:") ? address.slice("::ffff:".length) : address;

  return plain === "::1" || /^127(\.\d{1,3}){3}$/.test(plain);
}

/**
 * Rejects every request whose `Tailscale-User-Login` header is not `allowedUser` (SPEC §7).
 * `GET /api/health` is exempt from loopback addresses so the container healthcheck works.
 */
export function access(
  allowedUser: string | null,
  remoteAddress: (c: Context) => string | undefined = connectionAddress,
): MiddlewareHandler {
  const expected = allowedUser?.trim().toLowerCase() ?? "";

  return async (c, next) => {
    if (expected === "") return next();

    if (c.req.method === "GET" && c.req.path === "/api/health" && isLoopback(remoteAddress(c)))
      return next();

    if (c.req.header(LOGIN_HEADER)?.trim().toLowerCase() === expected) return next();

    if (c.req.path.startsWith("/api/"))
      return c.json(apiError("forbidden-user", "This user is not allowed"), 401);

    return c.text("Unauthorized", 401);
  };
}
