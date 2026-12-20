import { myPulls } from "../../github/activity.ts";
import type { Hono } from "hono";
import { GithubActivitySchema, githubRepository } from "@brain/shared";
import { z } from "zod";
import type { VaultIndex } from "../../index/vault-index.ts";
import { githubActivity, GithubActivityError } from "../../github/activity.ts";
import { apiError } from "../errors.ts";

export function registerGithubRoutes(app: Hono, index: VaultIndex, githubToken?: string | null) {
  let personal: { expires: number; data: Awaited<ReturnType<typeof myPulls>> } | undefined;
  app.get("/api/github/mine", async (c) => {
    if (c.req.query("private") !== "1") return c.body(null, 403);

    try {
      if (!personal || personal.expires < Date.now())
        personal = { data: await myPulls(githubToken), expires: Date.now() + 60000 };

      return c.json(personal.data);
    } catch (error) {
      return c.json(
        {
          message:
            error instanceof GithubActivityError ? error.message : "Unable to load pull requests.",
        },
        502,
      );
    }
  });
  const cache = new Map<string, { expires: number; data: z.infer<typeof GithubActivitySchema> }>();
  app.get("/api/github/activity", async (context) => {
    const path = context.req.query("path");

    if (!path) return context.json(apiError("bad-request", "Choose a project"), 400);
    const item = index.item(path, { includePrivate: context.req.query("private") === "1" });

    if (!item) return context.json(apiError("not-found", "Item not found"), 404);
    const repository = githubRepository(item);

    if (!repository)
      return context.json(apiError("not-found", "No unambiguous repository URL in this file"), 404);
    const key = repository.url;
    const hit = cache.get(key);

    if (hit && hit.expires > Date.now()) return context.json(hit.data);

    try {
      const data = await githubActivity(repository, fetch, githubToken ?? undefined);

      if (cache.size >= 100) cache.clear();
      cache.set(key, { expires: Date.now() + 60_000, data });

      return context.json(data);
    } catch (cause) {
      console.error("GitHub activity request failed", { repository: repository.url }, cause);

      return context.json(
        apiError(
          "internal",
          cause instanceof GithubActivityError ? cause.message : "GitHub unavailable",
        ),
        502,
      );
    }
  });
}
