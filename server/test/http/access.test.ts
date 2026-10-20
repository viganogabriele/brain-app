import { ApiErrorSchema } from "@brain/shared";
import { Hono } from "hono";
import { describe, expect, it } from "vite-plus/test";
import { access, isLoopback } from "../../src/http/access.ts";
import { health } from "../../src/http/routes/health.ts";

function build(allowedUser: string | null) {
  const app = new Hono();
  app.use("*", access(allowedUser));
  app.get(
    "/api/health",
    health(() => 7),
  );
  app.get("/api/meta", (c) => c.json({ ok: true }));
  app.post("/api/health", (c) => c.json({ ok: true }));
  app.get("/chat", (c) => c.text("shell"));

  return app;
}

function from(address: string) {
  return { incoming: { socket: { remoteAddress: address } } };
}

const login = (value: string) => ({ headers: { "Tailscale-User-Login": value } });

describe("access", () => {
  it("lets the allowed user through", async () => {
    const app = build("ada@example.com");
    const response = await app.request("/api/meta", login("ada@example.com"));

    expect(response.status).toBe(200);
    expect((await app.request("/chat", login("ada@example.com"))).status).toBe(200);
  });

  it("rejects a missing header with forbidden-user", async () => {
    const response = await build("ada@example.com").request("/api/meta");

    expect(response.status).toBe(401);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("forbidden-user");
  });

  it("rejects another user", async () => {
    const response = await build("ada@example.com").request("/api/meta", login("eve@example.com"));

    expect(response.status).toBe(401);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("forbidden-user");
  });

  it("answers pages with a plain text 401", async () => {
    const response = await build("ada@example.com").request("/chat", login("eve@example.com"));

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(await response.text()).toBe("Unauthorized");
  });

  it("compares case-insensitively after trimming", async () => {
    const app = build("  Ada@Example.com ");

    expect((await app.request("/api/meta", login("  ADA@example.COM  "))).status).toBe(200);
    expect((await app.request("/api/meta", login("ada@example.org"))).status).toBe(401);
  });

  it("does not check anything when ALLOWED_USER is unset", async () => {
    expect((await build(null).request("/api/meta")).status).toBe(200);
    expect((await build(null).request("/chat")).status).toBe(200);
  });

  it("exempts GET /api/health from loopback only", async () => {
    const app = build("ada@example.com");

    for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      const response = await app.request("/api/health", {}, from(address));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, version: 7 });
    }

    for (const address of ["172.17.0.1", "100.64.0.9", "::ffff:10.0.0.1"]) {
      expect((await app.request("/api/health", {}, from(address))).status).toBe(401);
    }

    expect((await app.request("/api/health")).status).toBe(401);
  });

  it("keeps the exemption to health and to GET", async () => {
    const app = build("ada@example.com");

    expect((await app.request("/api/meta", {}, from("127.0.0.1"))).status).toBe(401);
    expect((await app.request("/api/health", { method: "POST" }, from("127.0.0.1"))).status).toBe(
      401,
    );
  });

  it("recognises loopback addresses", () => {
    expect(isLoopback("127.1.2.3")).toBe(true);
    expect(isLoopback("::1")).toBe(true);
    expect(isLoopback("128.0.0.1")).toBe(false);
    expect(isLoopback("1270.0.0.1")).toBe(false);
    expect(isLoopback(undefined)).toBe(false);
  });
});
