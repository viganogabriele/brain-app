import { Hono } from "hono";
import { expect, it } from "vite-plus/test";
import { clientAddress, clientNetwork, connectionAddress } from "../../src/http/client-ip.ts";

it("ignores X-Forwarded-For unless TRUST_PROXY is enabled", async () => {
  const app = new Hono();
  app.get("/untrusted", (c) =>
    c.json({ ip: clientAddress(c, false), peer: connectionAddress(c) ?? null }),
  );
  app.get("/trusted", (c) =>
    c.json({ ip: clientAddress(c, true), peer: connectionAddress(c) ?? null }),
  );

  const env = { incoming: { socket: { remoteAddress: "10.0.0.2" } } };
  const headers = { "X-Forwarded-For": "198.51.100.1, 203.0.113.9" };

  const untrusted = await (await app.request("/untrusted", { headers }, env)).json();
  expect(untrusted).toEqual({ ip: "10.0.0.2", peer: "10.0.0.2" });

  const trusted = await (await app.request("/trusted", { headers }, env)).json();
  expect(trusted).toEqual({ ip: "203.0.113.9", peer: "10.0.0.2" });
});

it("falls back to unknown when connection info is unavailable", async () => {
  const app = new Hono();
  app.get("/ip", (c) => c.text(clientAddress(c, false)));

  const response = await app.request("/ip");
  expect(await response.text()).toBe("unknown");
});

it("groups IPv6 addresses by /64 and leaves everything else alone", () => {
  const cases = {
    "203.0.113.9": "203.0.113.9",
    "::ffff:203.0.113.9": "203.0.113.9",
    "2001:db8:1:2:3:4:5:6": "2001:db8:1:2::/64",
    "2001:DB8:1:2::9": "2001:db8:1:2::/64",
    "2001:db8::1": "2001:db8:0:0::/64",
    "fe80::1%eth0": "fe80:0:0:0::/64",
    "::1": "0:0:0:0::/64",
    unknown: "unknown",
    "50%-token": "50%-token",
  };

  for (const [address, network] of Object.entries(cases))
    expect(clientNetwork(address)).toBe(network);
});
