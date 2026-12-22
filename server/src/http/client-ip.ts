import { isIPv6 } from "node:net";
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
 * What a client is counted by: its IPv4 address, or the /64 of its IPv6 address, since one subscriber holds
 * a whole /64 and can use a new address for every request. Anything else is returned as it is.
 */
export function clientNetwork(address: string): string {
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, "");

  if (!isIPv6(plain)) return plain;

  // The URL parser gives every spelling of an address the same canonical form.
  const { hostname } = new URL(`http://[${plain.replace(/%.*$/, "")}]`);
  const [left = "", right = ""] = hostname.slice(1, -1).split("::");
  const head = left === "" ? [] : left.split(":");
  const tail = right === "" ? [] : right.split(":");
  const zeros = Array.from({ length: 8 - head.length - tail.length }, () => "0");

  return `${[...head, ...zeros, ...tail].slice(0, 4).join(":")}::/64`;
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
