import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ChatModelSchema } from "@brain/shared";
import type { Config } from "../config.ts";

type ChatModel = z.infer<typeof ChatModelSchema>;

const CodexCache = z.object({
  models: z.array(
    z.object({
      slug: z.string(),
      display_name: z.string(),
      visibility: z.string().optional(),
      priority: z.number().optional(),
    }),
  ),
});

/** The parts of Claude Code's own state file that name the models the account can see. */
const ClaudeState = z.object({
  additionalModelCostsCache: z.record(z.string(), z.unknown()).optional(),
  additionalModelOptionsCache: z.array(z.object({ value: z.string() })).optional(),
});

export interface ModelSources {
  codexCache: string;
  claudeState: string;
}

export function defaultModelSources(): ModelSources {
  return {
    codexCache: join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "models_cache.json"),
    claudeState: join(process.env.CLAUDE_CONFIG_DIR ?? homedir(), ".claude.json"),
  };
}

function compareVersions(a: number[], b: number[]): number {
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);

    if (difference) return difference;
  }

  return 0;
}

/** Most capable first; families not listed here follow, by name. */
const claudeRank = ["mythos", "fable", "opus", "sonnet", "haiku"];

function rank(family: string) {
  const index = claudeRank.indexOf(family);

  return index < 0 ? claudeRank.length : index;
}

interface ClaudeModel {
  id: string;
  family: string;
  version: number[];
}

/** `claude-opus-5-5`, `claude-haiku-4-5-20251001`, `claude-fable-5-2[1m]` → family and version. */
export function parseClaudeModel(raw: string): ClaudeModel | null {
  const id = raw.replace(/\[[^\]]*\]$/, "");
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);

  if (!match?.[1] || !match[2]) return null;

  return {
    id,
    family: match[1],
    version: [Number(match[2]), ...(match[3] ? [Number(match[3])] : [])],
  };
}

function claudeLabel(model: ClaudeModel) {
  return `${model.family.charAt(0).toUpperCase()}${model.family.slice(1)} ${model.version.join(".")}`;
}

/** The family a configured model names: an alias (`opus`) or a full model id. */
function familyOf(configured: string) {
  return parseClaudeModel(configured)?.family ?? configured.toLowerCase();
}

/** The newest model of every Claude family the local Claude Code installation knows about. */
export async function claudeModels(
  config: Pick<Config, "claudeModel" | "claudeDeepModel">,
  statePath: string,
): Promise<ChatModel[]> {
  const fallback: ChatModel[] = [
    { value: "default", label: config.claudeModel, provider: "claude" },
    { value: "deep", label: config.claudeDeepModel, provider: "claude" },
  ];

  let state: z.infer<typeof ClaudeState>;

  try {
    state = ClaudeState.parse(JSON.parse(await readFile(statePath, "utf8")));
  } catch {
    return fallback;
  }

  const latest = new Map<string, ClaudeModel>();

  for (const raw of [
    ...Object.keys(state.additionalModelCostsCache ?? {}),
    ...(state.additionalModelOptionsCache ?? []).map((option) => option.value),
  ]) {
    const model = parseClaudeModel(raw);

    if (!model) continue;
    const current = latest.get(model.family);

    if (!current || compareVersions(model.version, current.version) > 0)
      latest.set(model.family, model);
  }

  if (!latest.size) return fallback;

  const defaultFamily = familyOf(config.claudeModel);
  const deepFamily = familyOf(config.claudeDeepModel);
  const models: (ChatModel & { family: string })[] = [];

  for (const model of latest.values()) {
    const value =
      model.family === defaultFamily
        ? "default"
        : model.family === deepFamily
          ? "deep"
          : `claude:${model.id}`;

    models.push({ value, label: claudeLabel(model), provider: "claude", family: model.family });
  }

  // A configured model outside every known family still gets its choice.
  for (const [value, configured, family] of [
    ["default", config.claudeModel, defaultFamily],
    ["deep", config.claudeDeepModel, deepFamily],
  ] as const) {
    if (!latest.has(family) && !models.some((model) => model.value === value))
      models.push({ value, label: configured, provider: "claude", family });
  }

  return models
    .toSorted((a, b) => rank(a.family) - rank(b.family) || a.family.localeCompare(b.family))
    .map(({ family: _family, ...model }) => ChatModelSchema.parse(model));
}

export interface CodexFamily {
  family: string;
  version: number[];
}

/** `gpt-6.2-sol` → family `gpt-sol`, version [6, 2]. Slugs without a version are their own family. */
export function parseCodexSlug(slug: string): CodexFamily {
  const parts = slug.split("-");
  const index = parts.findIndex((part) => /^\d+(?:\.\d+)*$/.test(part));

  if (index < 0) return { family: slug, version: [] };

  return {
    family: parts.filter((_, other) => other !== index).join("-"),
    version: (parts[index] ?? "").split(".").map(Number),
  };
}

/** The newest listed model of every Codex family (Sol, Astra, Terra, Luna…), as the CLI ranks them. */
export async function codexModels(
  config: Pick<Config, "codexModel">,
  cachePath: string,
): Promise<ChatModel[]> {
  const configured: ChatModel = {
    value: "codex",
    label: config.codexModel ?? "Codex default",
    provider: "codex",
  };

  let cache: z.infer<typeof CodexCache>;

  try {
    cache = CodexCache.parse(JSON.parse(await readFile(cachePath, "utf8")));
  } catch {
    // The configured CLI remains usable before its first successful model-cache refresh.
    return [configured];
  }

  const latest = new Map<
    string,
    { slug: string; label: string; version: number[]; priority: number }
  >();

  for (const [position, model] of cache.models.entries()) {
    if (model.visibility === "hide") continue;
    const { family, version } = parseCodexSlug(model.slug);
    const current = latest.get(family);
    const priority = model.priority ?? position;

    if (
      !current ||
      compareVersions(version, current.version) > 0 ||
      (compareVersions(version, current.version) === 0 && priority < current.priority)
    )
      latest.set(family, { slug: model.slug, label: model.display_name, version, priority });
  }

  const models = [...latest.values()]
    .toSorted((a, b) => a.priority - b.priority)
    .flatMap((model) => {
      const parsed = ChatModelSchema.safeParse({
        value: model.slug === config.codexModel ? "codex" : `codex:${model.slug}`,
        label: model.label,
        provider: "codex",
      });

      return parsed.success ? [parsed.data] : [];
    });

  // Without a configured model the CLI default stays available only when nothing else is.
  if (config.codexModel && !models.some((model) => model.value === "codex"))
    models.unshift(configured);

  return models.length ? models : [configured];
}

export async function chatModels(
  config: Pick<Config, "agentProviders" | "claudeModel" | "claudeDeepModel" | "codexModel">,
  sources: ModelSources = defaultModelSources(),
): Promise<ChatModel[]> {
  const [claude, codex] = await Promise.all([
    config.agentProviders.includes("claude") ? claudeModels(config, sources.claudeState) : [],
    config.agentProviders.includes("codex") ? codexModels(config, sources.codexCache) : [],
  ]);

  return [...claude, ...codex];
}
