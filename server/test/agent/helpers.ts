import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { AgentEvent } from "@brain/shared";
import { afterEach } from "vite-plus/test";

import type { AgentProvider, RunRequest } from "../../src/agent/provider.ts";

export const fixtures = join(import.meta.dirname, "../fixtures/agent-streams");
export const replay = join(fixtures, "replay.mjs");
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

export async function tempDir(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "agent-provider-"));
  directories.push(path);

  return path;
}

export function request(overrides: Partial<RunRequest> = {}): RunRequest {
  return {
    cwd: process.cwd(),
    prompt: "Read a.md",
    model: null,
    appendSystemPrompt: "Follow the rules.",
    allowedTools: ["Read", "Edit", "Write", "Glob", "Grep"],
    signal: new AbortController().signal,
    ...overrides,
  };
}

export function fixtureEnv(file?: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    AGENT_FIXTURE: file ? join(fixtures, file) : undefined,
    ...extra,
  };
}

export async function collect(provider: AgentProvider, run = request()): Promise<AgentEvent[]> {
  return drain(provider.run(run));
}

export async function synthetic(lines: string[]): Promise<string> {
  const path = join(await tempDir(), "stream.jsonl");
  await writeFile(path, lines.join("\n"));

  return path;
}

export async function drain(stream: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const output: AgentEvent[] = [];

  for await (const event of stream) {
    output.push(event);
  }

  return output;
}
