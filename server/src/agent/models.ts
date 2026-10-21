import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ChatModelSchema } from "@brain/shared";
import type { Config } from "../config.ts";

const ModelCache = z.object({
  models: z.array(
    z.object({ slug: z.string(), display_name: z.string(), visibility: z.string().optional() }),
  ),
});

export async function chatModels(
  config: Pick<Config, "agentProviders" | "claudeModel" | "claudeDeepModel" | "codexModel">,
  cachePath = join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "models_cache.json"),
) {
  const models: z.infer<typeof ChatModelSchema>[] = [];

  if (config.agentProviders.includes("claude"))
    models.push(
      { value: "default", label: config.claudeModel, provider: "claude" },
      { value: "deep", label: config.claudeDeepModel, provider: "claude" },
    );

  if (config.agentProviders.includes("codex")) {
    models.push({ value: "codex", label: config.codexModel ?? "Codex default", provider: "codex" });

    try {
      const cache = ModelCache.parse(JSON.parse(await readFile(cachePath, "utf8")));

      for (const model of cache.models) {
        const parsed = ChatModelSchema.safeParse({
          value: `codex:${model.slug}`,
          label: model.display_name,
          provider: "codex",
        });

        if (model.visibility !== "hide" && parsed.success && model.slug !== config.codexModel)
          models.push(parsed.data);
      }
    } catch {
      // The configured CLI remains usable before its first successful model-cache refresh.
    }
  }

  return models;
}
