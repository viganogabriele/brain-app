import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { chatModels, parseClaudeModel, parseCodexSlug } from "../../src/agent/models.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "brain-models-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const config = {
  agentProviders: ["claude", "codex"],
  claudeModel: "sonnet",
  claudeDeepModel: "opus",
  codexModel: null,
};

interface CodexCacheFixture {
  models: { slug: string; display_name: string; visibility: string; priority: number }[];
}

interface ClaudeStateFixture {
  additionalModelCostsCache?: Record<string, { inputTokens?: number }>;
  additionalModelOptionsCache?: { value: string; label: string }[];
}

async function sources(codex?: CodexCacheFixture, claude?: ClaudeStateFixture) {
  const codexCache = join(root, "models.json");
  const claudeState = join(root, "claude.json");

  if (codex !== undefined) await writeFile(codexCache, JSON.stringify(codex));

  if (claude !== undefined) await writeFile(claudeState, JSON.stringify(claude));

  return { codexCache, claudeState };
}

it("parses model names into families and versions", () => {
  expect(parseCodexSlug("gpt-6.2-sol")).toEqual({ family: "gpt-sol", version: [6, 2] });
  expect(parseCodexSlug("gpt-6-luna")).toEqual({ family: "gpt-luna", version: [6] });
  expect(parseCodexSlug("gpt-reserve")).toEqual({ family: "gpt-reserve", version: [] });
  expect(parseClaudeModel("claude-opus-5-5")).toEqual({
    id: "claude-opus-5-5",
    family: "opus",
    version: [5, 5],
  });
  expect(parseClaudeModel("claude-haiku-4-5-20251001")?.version).toEqual([4, 5]);
  expect(parseClaudeModel("claude-fable-5-2[1m]")?.id).toBe("claude-fable-5-2");
  expect(parseClaudeModel("claude-mythos-5")?.version).toEqual([5]);
  expect(parseClaudeModel("gpt-6")).toBeNull();
});

it("lists only the newest model of every family, newest families first", async () => {
  const paths = await sources(
    {
      models: [
        { slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", visibility: "list", priority: 1 },
        { slug: "gpt-6.2-astra", display_name: "GPT-6.2-Astra", visibility: "list", priority: 2 },
        { slug: "gpt-6.1-sol", display_name: "GPT-6.1-Sol", visibility: "list", priority: 3 },
        { slug: "gpt-6.1-terra", display_name: "GPT-6.1 Terra", visibility: "list", priority: 4 },
        { slug: "gpt-6-astra", display_name: "GPT-6-Astra", visibility: "list", priority: 5 },
        { slug: "gpt-reserve", display_name: "Reserve", visibility: "hide", priority: 7 },
        { slug: "gpt-6-luna", display_name: "GPT-6-Luna", visibility: "list", priority: 8 },
        { slug: "gpt-5.6-terra", display_name: "GPT-5.6-Terra", visibility: "list", priority: 10 },
      ],
    },
    {
      additionalModelCostsCache: {
        "claude-haiku-4-5-20251001": {},
        "claude-haiku-5-5": {},
        "claude-mythos-5-1": {},
        "claude-mythos-5-2": {},
        "claude-opus-4-8": {},
        "claude-opus-5-5": {},
        "claude-sonnet-5": {},
        "claude-sonnet-5-5": {},
      },
      additionalModelOptionsCache: [{ value: "claude-fable-5-2[1m]", label: "Fable" }],
    },
  );

  expect(await chatModels(config, paths)).toEqual([
    { value: "claude:claude-mythos-5-2", label: "Mythos 5.2", provider: "claude" },
    { value: "claude:claude-fable-5-2", label: "Fable 5.2", provider: "claude" },
    { value: "deep", label: "Opus 5.5", provider: "claude" },
    { value: "default", label: "Sonnet 5.5", provider: "claude" },
    { value: "claude:claude-haiku-5-5", label: "Haiku 5.5", provider: "claude" },
    { value: "codex:gpt-6.2-sol", label: "GPT-6.2-Sol", provider: "codex" },
    { value: "codex:gpt-6.2-astra", label: "GPT-6.2-Astra", provider: "codex" },
    { value: "codex:gpt-6.1-terra", label: "GPT-6.1 Terra", provider: "codex" },
    { value: "codex:gpt-6-luna", label: "GPT-6-Luna", provider: "codex" },
  ]);
});

it("falls back to the configured models while the CLIs have no caches", async () => {
  const paths = await sources(undefined, undefined);

  expect(await chatModels(config, paths)).toEqual([
    { value: "default", label: "sonnet", provider: "claude" },
    { value: "deep", label: "opus", provider: "claude" },
    { value: "codex", label: "Codex default", provider: "codex" },
  ]);
  expect(await chatModels({ ...config, agentProviders: ["claude"] }, paths)).toHaveLength(2);
});

it("keeps a configured Codex model and a configured Claude model outside known families", async () => {
  const paths = await sources(
    {
      models: [
        { slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", visibility: "list", priority: 1 },
        { slug: "gpt-6.1-sol", display_name: "GPT-6.1-Sol", visibility: "list", priority: 3 },
      ],
    },
    { additionalModelCostsCache: { "claude-opus-5-5": {} } },
  );

  expect(
    await chatModels(
      { ...config, claudeModel: "my-proxy-model", codexModel: "gpt-6.1-sol" },
      paths,
    ),
  ).toEqual([
    { value: "deep", label: "Opus 5.5", provider: "claude" },
    { value: "default", label: "my-proxy-model", provider: "claude" },
    { value: "codex", label: "gpt-6.1-sol", provider: "codex" },
    { value: "codex:gpt-6.2-sol", label: "GPT-6.2-Sol", provider: "codex" },
  ]);
});
