import { expect, it, vi } from "vite-plus/test";
import { Hono } from "hono";
import { z } from "zod";
import { assignments } from "../../src/http/assignments.ts";
import { myPulls } from "../../src/github/activity.ts";

it("limits guest access to one assignment and rejects stale, rotated, revoked and expired links", async () => {
  const store = assignments(":memory:");

  try {
    const app = new Hono();
    store.publicRoutes(app);
    store.owner(app);
    const owner = "/api/assignments?private=1";

    const post = (
      path: string,
      data:
        | { action: string; id?: string | undefined }
        | { key: string; change?: { version: number; status: string; note: string } | undefined },
    ) =>
      app.request(path, {
        method: "POST",
        body: JSON.stringify(data),
        headers: { "Content-Type": "application/json" },
      });

    expect((await app.request("/api/assignments")).status).toBe(403);

    const link = async (data: { action: string; id?: string | undefined }) =>
      z.object({ key: z.string() }).parse(await (await post(owner, data)).json()).key;

    const create = { action: "create", title: "Deliver", person: "Private", project: "secret.md" };
    const key = await link(create);

    const guest = (value: string, change?: { version: number; status: string; note: string }) =>
      post("/share/task", { key: value, change });

    expect(await (await guest(key)).json()).toEqual({
      title: "Deliver",
      version: 1,
      note: "",
      status: "Open",
      updated: expect.any(Number),
    });
    const change = { version: 1, status: "Done", note: "Sent" };
    expect((await guest(key, change)).status).toBe(200);
    expect((await guest(key, change)).status).toBe(409);
    const list = await (await app.request(owner)).json();
    expect(list).toMatchObject([{ status: "Done", note: "Sent" }]);
    const id = z.array(z.object({ id: z.string() })).parse(list)[0]?.id;
    const next = await link({ action: "renew", id });
    expect((await guest(key)).status).toBe(404);
    expect((await guest(next)).status).toBe(200);
    await post(owner, { action: "revoke", id });
    expect((await guest(next)).status).toBe(404);
    const exp = await link(create);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 86400000);
    expect((await guest(exp)).status).toBe(404);
  } finally {
    vi.restoreAllMocks();
    store.close();
  }
});

it("loads open authored pulls past the first page", async () => {
  const result = await myPulls("fake", async (input) => {
    const url = new URL(z.string().parse(input));

    if (url.pathname === "/user") return Response.json({ login: "reader" });
    expect(url.searchParams.get("q")).toBe("author:reader is:pr is:open");
    const first = url.searchParams.get("page") === "1";

    return Response.json({
      total_count: 101,
      items: Array.from({ length: first ? 100 : 1 }, (_, i) => ({
        number: i + 1,
        title: "Change",
        html_url: "https://github.com/org/" + (first ? "one" : "two") + "/pull/" + (i + 1),
      })),
    });
  });

  expect(result.pulls).toHaveLength(101);
});
