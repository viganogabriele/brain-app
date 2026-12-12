import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

export function connectionAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}

/**
 * The client's address. Behind a trusted reverse proxy (TRUST_PROXY) it is the last X-Forwarded-For entry,
 * the one the proxy itself appended; otherwise the TCP peer. Headers are never read without TRUST_PROXY.
 */
export function clientAddress(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header("X-Forwarded-For")?.split(",").at(-1)?.trim();

    if (forwarded) return forwarded;
  }

  return connectionAddress(c) ?? "unknown";
}
