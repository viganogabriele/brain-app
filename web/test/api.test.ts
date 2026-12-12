import { describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { ApiRequestError, createApiClient, itemApiPath } from "../src/lib/api.ts";

function answer(code: string) {
  return vi.fn<typeof fetch>(async () =>
    Response.json({ error: { code, message: "x" } }, { status: 401 }),
  );
}

describe("API client", () => {
  it("builds API URLs and encodes queries, adding private only while enabled", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ value: 1 }));
    let isPrivate = false;
    const api = createApiClient({ fetch: fetcher, isPrivate: () => isPrivate });
    const schema = z.object({ value: z.number() });
    await expect(api.get("search", schema, { q: "a & b", private: "1" })).resolves.toEqual({
      value: 1,
    });
    expect(fetcher.mock.calls[0]?.[0]).toBe("/api/search?q=a+%26+b");
    isPrivate = true;
    await api.get("/api/meta", schema);
    expect(fetcher.mock.calls[1]?.[0]).toBe("/api/meta?private=1");
    isPrivate = false;
    await api.get("/today", schema);
    expect(fetcher.mock.calls[2]?.[0]).toBe("/api/today");
  });

  it("asks to sign in again when the session has ended, but not for other 401s", async () => {
    const onSignInNeeded = vi.fn();

    await expect(
      createApiClient({
        fetch: answer("session-expired"),
        isPrivate: () => false,
        onSignInNeeded,
      }).get("meta", z.string()),
    ).rejects.toBeInstanceOf(ApiRequestError);
    expect(onSignInNeeded).toHaveBeenCalledTimes(1);

    await expect(
      createApiClient({
        fetch: answer("forbidden-user"),
        isPrivate: () => false,
        onSignInNeeded,
      }).get("meta", z.string()),
    ).rejects.toBeInstanceOf(ApiRequestError);
    expect(onSignInNeeded).toHaveBeenCalledTimes(1);
  });

  it("encodes each item path segment", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json("ok"));
    const api = createApiClient({ fetch: fetcher, isPrivate: () => false });
    expect(itemApiPath("a b/c#d.md")).toBe("/api/items/a%20b/c%23d.md");
    await api.get(itemApiPath("a b/c#d.md"), z.string());
    expect(fetcher.mock.calls[0]?.[0]).toBe("/api/items/a%20b/c%23d.md");
  });

  it("validates successful responses with the supplied schema", async () => {
    const api = createApiClient({
      fetch: async () => Response.json({ value: "wrong" }),
      isPrivate: () => false,
    });

    await expect(api.get("meta", z.object({ value: z.number() }))).rejects.toBeInstanceOf(
      ApiRequestError,
    );
  });

  it("sends JSON and validates the response", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));
    const api = createApiClient({ fetch: fetcher, isPrivate: () => true });
    await expect(
      api.post("ops/undo", { commit: "abc1234" }, z.object({ ok: z.boolean() })),
    ).resolves.toEqual({ ok: true });
    expect(fetcher.mock.calls[0]).toEqual([
      "/api/ops/undo?private=1",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: '{"commit":"abc1234"}',
      },
    ]);
  });

  it("parses API errors and preserves status, code and message", async () => {
    const api = createApiClient({
      fetch: async () =>
        Response.json({ error: { code: "not-found", message: "No such item" } }, { status: 404 }),
      isPrivate: () => false,
    });

    const request = api.get("items/missing.md", z.string());
    await expect(request).rejects.toBeInstanceOf(ApiRequestError);
    await expect(request).rejects.toMatchObject({
      status: 404,
      code: "not-found",
      message: "No such item",
    });
  });

  it("reports non-JSON HTTP errors as ApiRequestError", async () => {
    const api = createApiClient({
      fetch: async () => new Response("unavailable", { status: 503, statusText: "Unavailable" }),
      isPrivate: () => false,
    });

    await expect(api.get("meta", z.string())).rejects.toMatchObject({
      status: 503,
      code: "http_error",
      message: "Unavailable",
    });
  });
});
