import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { codexArgs, createCodexProvider } from "../../src/agent/codex.ts";
import { collect, drain, fixtureEnv, replay, request, synthetic, tempDir } from "./helpers.ts";

function provider(file?: string, extra: NodeJS.ProcessEnv = {}) {
  return createCodexProvider({ bin: replay, env: fixtureEnv(file, extra) });
}

describe("codexArgs", () => {
  it.each([null, "configured-model"])("starts with configured model %s", (model) => {
    expect(codexArgs(request({ cwd: "/tmp/worktree", model: "opus" }), model)).toEqual([
      "exec",
      "--json",
      "-C",
      "/tmp/worktree",
      "-s",
      "workspace-write",
      "--skip-git-repo-check",
      ...(model ? [`--model=${model}`] : []),
      "-c",
      "sandbox_workspace_write.network_access=false",
      "-",
    ]);
  });

  it.each([null, "configured-model"])("resumes with configured model %s", (model) => {
    expect(codexArgs(request({ sessionId: "session-1" }), model)).toEqual([
      "exec",
      "resume",
      "session-1",
      "--json",
      ...(model ? [`--model=${model}`] : []),
      "-c",
      "sandbox_workspace_write.network_access=false",
      "-c",
      'sandbox_mode="workspace-write"',
      "-",
    ]);
  });
});

describe("Codex stream", () => {
  it("parses the captured command, file change and separated assistant messages", async () => {
    const cwd = await tempDir();
    expect(await collect(provider("codex-success.jsonl"), request({ cwd }))).toEqual([
      { type: "session", sessionId: "01a15a2c-622e-76d0-b0e9-5b613e1d1df7" },
      { type: "text", text: "I’ll append the requested line to `a.md`." },
      {
        type: "tool",
        step: {
          id: "item_1",
          name: "command_execution",
          kind: "search",
          summary: expect.stringContaining("pwd && rg --files"),
        },
      },
      {
        type: "tool",
        step: {
          id: "item_2:0",
          name: "file_change",
          kind: "edit",
          summary: relative(cwd, "/data/worktrees/run-1/a.md"),
        },
      },
      { type: "text", text: "\n\ndone" },
      { type: "done" },
    ]);
  });

  it.each([undefined, "session-1"])(
    "sends the combined prompt over stdin (session %s)",
    async (sessionId) => {
      const cwd = await tempDir();
      const path = join(cwd, "stdin.txt");
      const prompt = "Read attached a.md.\nKeep the next line.";

      const agent = createCodexProvider({
        bin: replay,
        model: "configured-model",
        env: fixtureEnv("codex-success.jsonl", { AGENT_STDIN: path }),
      });

      await collect(agent, request({ cwd, prompt, sessionId }));
      expect(await readFile(path, "utf8")).toBe(`Follow the rules.\n\n${prompt}`);
      expect(codexArgs(request({ cwd, prompt, sessionId }), null)).not.toContain(prompt);
    },
  );

  it("deduplicates a usage-limit error and turn failure", async () => {
    expect(await collect(provider("codex-limit.jsonl"))).toEqual([
      {
        type: "error",
        kind: "unavailable",
        message: "You hit your limit. Try again at 2026-10-21T12:00:00Z.",
        retryAfter: "2026-10-21T12:00:00.000Z",
      },
    ]);
  });

  it("keeps ordinary failures from triggering fallback", async () => {
    expect(await collect(provider("codex-other.jsonl"))).toEqual([
      { type: "error", kind: "other", message: "Could not write file", retryAfter: null },
    ]);
  });

  it.each([
    "Usage limit",
    "Rate limit",
    "hit your limit",
    "Log in",
    "Auth failed",
    "Quota exceeded",
  ])("recognizes %s", async (message) => {
    const file = await synthetic([JSON.stringify({ type: "error", message })]);
    expect(await collect(provider(undefined, { AGENT_FIXTURE: file }))).toEqual([
      { type: "error", kind: "unavailable", message, retryAfter: null },
    ]);
  });

  it("parses a relative reset time", async () => {
    const file = await synthetic(['{"type":"error","message":"Try again in 5 minutes"}']);
    const before = Date.now();
    const result = await collect(provider(undefined, { AGENT_FIXTURE: file }));
    const after = Date.now();
    expect(result).toHaveLength(1);
    const error = result[0];

    if (error?.type !== "error" || !error.retryAfter) {
      throw new Error("Expected a retry time");
    }

    expect(error.kind).toBe("unavailable");
    expect(Date.parse(error.retryAfter)).toBeGreaterThanOrEqual(before + 300_000);
    expect(Date.parse(error.retryAfter)).toBeLessThanOrEqual(after + 300_000);
  });

  it("emits a step for each file change with a distinct id", async () => {
    const file = await synthetic([
      '{"type":"item.completed","item":{"id":"files","type":"file_change","changes":[{"path":"a.md","kind":"add"},{"path":"b.md","kind":"update"},{"path":"c.md","kind":"delete"}]}}',
      '{"type":"turn.completed"}',
    ]);

    expect(await collect(provider(undefined, { AGENT_FIXTURE: file }))).toEqual([
      {
        type: "tool",
        step: { id: "files:0", name: "file_change", kind: "write", summary: "a.md" },
      },
      { type: "tool", step: { id: "files:1", name: "file_change", kind: "edit", summary: "b.md" } },
      {
        type: "tool",
        step: { id: "files:2", name: "file_change", kind: "other", summary: "delete c.md" },
      },
      { type: "done" },
    ]);
  });

  it("recognizes the configured check command inside a shell wrapper", async () => {
    const file = await synthetic([
      JSON.stringify({
        type: "item.completed",
        item: {
          id: "check",
          type: "command_execution",
          command: '/bin/bash -lc "python3 scripts/verify.py"',
        },
      }),
      '{"type":"turn.completed"}',
    ]);

    const result = await collect(
      provider(undefined, { AGENT_FIXTURE: file }),
      request({ allowedTools: ["Bash(python3 scripts/verify.py)"] }),
    );

    expect(result[0]).toEqual(
      expect.objectContaining({ type: "tool", step: expect.objectContaining({ kind: "check" }) }),
    );
  });

  it.each([
    ["Auth required", "unavailable"],
    ["Process crashed", "other"],
  ])("classifies a crash: %s", async (message, kind) => {
    expect(await collect(provider(undefined, { AGENT_STDERR: message, AGENT_EXIT: "1" }))).toEqual([
      { type: "error", kind, message, retryAfter: null },
    ]);
  });

  it("reports missing binaries as unavailable", async () => {
    const agent = createCodexProvider({ bin: join(await tempDir(), "missing") });
    expect(await collect(agent)).toEqual([
      expect.objectContaining({ type: "error", kind: "unavailable" }),
    ]);
  });

  it("suppresses output after abort", async () => {
    const controller = new AbortController();

    const run = provider("codex-success.jsonl", { AGENT_WAIT: "10000" }).run(
      request({ signal: controller.signal }),
    );

    expect((await run[Symbol.asyncIterator]().next()).value).toEqual(
      expect.objectContaining({ type: "session" }),
    );
    controller.abort();
    expect(await drain(run)).toEqual([]);
  });
});
