import { readFile } from "node:fs/promises";
import { relative, join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { claudeArgs, createClaudeProvider } from "../../src/agent/claude.ts";
import { collect, drain, fixtureEnv, replay, request, synthetic, tempDir } from "./helpers.ts";

const base = ["-p", "--output-format", "stream-json", "--verbose"];

const policy = [
  "--permission-mode",
  "dontAsk",
  "--strict-mcp-config",
  "--mcp-config",
  '{"mcpServers":{}}',
  "--setting-sources",
  "",
  "--settings",
  expect.any(String),
  "--",
  "Read a.md",
];

const tail = [
  "--append-system-prompt",
  "Follow the rules.",
  "--tools",
  "Read,Edit,Write,Glob,Grep",
  "--allowedTools",
  "Read(./**)",
  "Edit(./**)",
  "Glob(./**)",
  "Grep(./**)",
  ...policy,
];

function provider(file?: string, extra: NodeJS.ProcessEnv = {}) {
  return createClaudeProvider({
    defaultModel: "sonnet",
    bin: replay,
    env: fixtureEnv(file, extra),
  });
}

describe("claudeArgs", () => {
  it("uses the CLI default for a null model", () => {
    expect(claudeArgs(request(), "sonnet")).toEqual([...base, ...tail]);
  });

  it("sets the default model without a fallback", () => {
    expect(claudeArgs(request({ model: "sonnet" }), "sonnet")).toEqual([
      ...base,
      "--model",
      "sonnet",
      ...tail,
    ]);
  });

  it("resumes the provider session", () => {
    expect(claudeArgs(request({ sessionId: "session-1" }), "sonnet")).toEqual([
      ...base,
      "--resume",
      "session-1",
      ...tail,
    ]);
  });

  it("uses the deep model with a fallback", () => {
    expect(claudeArgs(request({ model: "opus" }), "sonnet")).toEqual([
      ...base,
      "--model",
      "opus",
      "--fallback-model",
      "sonnet",
      ...tail,
    ]);
  });

  it("never exposes Bash even when a check rule is requested", () => {
    const args = claudeArgs(
      request({ allowedTools: ["Read", "Bash(python3 tools/check.py)"] }),
      "sonnet",
    );

    expect(args).toEqual([
      ...base,
      "--append-system-prompt",
      "Follow the rules.",
      "--tools",
      "Read",
      "--allowedTools",
      "Read(./**)",
      ...policy,
    ]);
    const settings = JSON.parse(args[args.indexOf("--settings") + 1] ?? "{}");
    expect(settings).toMatchObject({
      disableAllHooks: true,
      permissions: { blockReadsOutsideWorkingDirectories: true },
    });
    expect(settings.permissions.deny).toContain("Bash");
    expect(settings.permissions.deny).toContain("Edit(./.git)");
  });

  it("disables all tools when none are allowed", () => {
    const args = claudeArgs(request({ allowedTools: ["Bash", "WebFetch"] }), "sonnet");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args).not.toContain("--allowedTools");
  });
});

describe("Claude stream", () => {
  it("parses the captured stream and ignores tool results and warning limits", async () => {
    const cwd = await tempDir();
    expect(await collect(provider("claude-success.jsonl"), request({ cwd }))).toEqual([
      { type: "session", sessionId: "14007959-d542-4fb2-9468-ba87c59ce195" },
      {
        type: "tool",
        step: {
          id: "toolu_012YHoqeCNumcg5vX9GyAm8L",
          name: "Read",
          kind: "read",
          summary: relative(cwd, "/data/worktrees/run-1/a.md"),
        },
      },
      { type: "text", text: "# hello" },
      { type: "done" },
    ]);
  });

  it.each([
    ["claude-rate-limit.jsonl", "unavailable", "2026-10-21T17:00:00.000Z"],
    ["claude-auth.jsonl", "unavailable", null],
    ["claude-overloaded.jsonl", "unavailable", null],
    ["claude-other.jsonl", "other", null],
  ])("classifies %s", async (file, kind, retryAfter) => {
    expect(await collect(provider(file ?? undefined))).toEqual([
      expect.objectContaining({ type: "error", kind, retryAfter }),
    ]);
  });

  it.each([401, 403, 429, 503, 529])(
    "recognizes API status %i without matching text",
    async (status) => {
      const file = await synthetic([
        JSON.stringify({
          type: "result",
          is_error: true,
          api_error_status: status,
          result: "Request failed",
        }),
      ]);

      expect(await collect(provider(undefined, { AGENT_FIXTURE: file }))).toEqual([
        { type: "error", kind: "unavailable", message: "Request failed", retryAfter: null },
      ]);
    },
  );

  it.each([
    "Usage limit",
    "rate limit",
    "limit reached",
    "Log in",
    "Authentication needed",
    "No credit",
    "overloaded",
    "unavailable",
  ])("recognizes %s in result text", async (message) => {
    const file = await synthetic([
      JSON.stringify({ type: "result", is_error: true, result: message }),
    ]);

    expect(await collect(provider(undefined, { AGENT_FIXTURE: file }))).toEqual([
      { type: "error", kind: "unavailable", message, retryAfter: null },
    ]);
  });

  it("keeps a rejected limit even if a success result follows", async () => {
    const file = await synthetic([
      '{"type":"rate_limit_event","rate_limit_info":{"status":"rejected","resetsAt":1792602000}}',
      '{"type":"result","is_error":false,"result":"finished"}',
    ]);

    expect(await collect(provider(undefined, { AGENT_FIXTURE: file }))).toEqual([
      {
        type: "error",
        kind: "unavailable",
        message: "finished",
        retryAfter: "2026-10-21T17:00:00.000Z",
      },
    ]);
  });

  it.each([
    ["Please log in", "unavailable"],
    ["Segmentation fault", "other"],
  ])("classifies a crash: %s", async (message, kind) => {
    expect(await collect(provider(undefined, { AGENT_STDERR: message, AGENT_EXIT: "1" }))).toEqual([
      { type: "error", kind, message, retryAfter: null },
    ]);
  });

  it("does not treat stderr on successful exit as an availability failure", async () => {
    expect(await collect(provider(undefined, { AGENT_STDERR: "Login helper diagnostic" }))).toEqual(
      [{ type: "error", kind: "other", message: "Login helper diagnostic", retryAfter: null }],
    );
  });

  it("ignores stdin so the CLI can start immediately", async () => {
    const cwd = await tempDir();
    const path = join(cwd, "stdin.txt");
    await collect(provider("claude-success.jsonl", { AGENT_STDIN: path }), request({ cwd }));
    expect(await readFile(path, "utf8")).toBe("");
  });

  it("reports a missing binary as unavailable", async () => {
    const missing = createClaudeProvider({
      defaultModel: "sonnet",
      bin: join(await tempDir(), "missing"),
    });

    expect(await collect(missing)).toEqual([
      expect.objectContaining({ type: "error", kind: "unavailable", retryAfter: null }),
    ]);
  });

  it("reports malformed output as an ordinary error", async () => {
    const file = await synthetic(["not json"]);
    expect(await collect(provider(undefined, { AGENT_FIXTURE: file }))).toEqual([
      expect.objectContaining({ type: "error", kind: "other" }),
    ]);
  });

  it("aborts the running process and suppresses later output", async () => {
    const cwd = await tempDir();
    const pidPath = join(cwd, "pid");
    const controller = new AbortController();

    const run = provider("claude-success.jsonl", { AGENT_PID: pidPath, AGENT_WAIT: "10000" }).run(
      request({ cwd, signal: controller.signal }),
    );

    const first = await run[Symbol.asyncIterator]().next();
    expect(first.value).toEqual({
      type: "session",
      sessionId: "14007959-d542-4fb2-9468-ba87c59ce195",
    });
    controller.abort();
    expect(await drain(run)).toEqual([]);
    const pid = Number(await readFile(pidPath, "utf8"));
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it("does not launch an already aborted run", async () => {
    expect(
      await collect(provider("claude-success.jsonl"), request({ signal: AbortSignal.abort() })),
    ).toEqual([]);
  });
});
