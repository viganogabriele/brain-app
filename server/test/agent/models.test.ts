import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { chatModels } from "../../src/agent/models.ts";

it("shows only configured providers and model names reported by the local Codex cache", async () => {
  const root = await mkdtemp(join(tmpdir(), "brain-models-"));
  const cache = join(root, "models.json");

  try {
    await writeFile(
      cache,
      JSON.stringify({
        models: [
          { slug: "gpt-test", display_name: "GPT test", visibility: "list" },
          { slug: "hidden", display_name: "Internal", visibility: "hide" },
        ],
      }),
    );

    const config = {
      agentProviders: ["claude", "codex"],
      claudeModel: "configured-sonnet",
      claudeDeepModel: "configured-opus",
      codexModel: null,
    };

    expect(await chatModels(config, cache)).toEqual([
      { value: "default", label: "configured-sonnet", provider: "claude" },
      { value: "deep", label: "configured-opus", provider: "claude" },
      { value: "codex", label: "Codex default", provider: "codex" },
      { value: "codex:gpt-test", label: "GPT test", provider: "codex" },
    ]);
    expect(await chatModels({ ...config, agentProviders: ["claude"] }, cache)).toHaveLength(2);
    expect(
      await chatModels({ ...config, agentProviders: ["codex"] }, join(root, "missing")),
    ).toEqual([{ value: "codex", label: "Codex default", provider: "codex" }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
