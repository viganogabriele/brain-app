import { describe, expect, it } from "vite-plus/test";

import { retryTime, runToolKind, toolKind } from "../../src/agent/provider.ts";

describe("toolKind", () => {
  it.each([
    ["Read", "a.md", "read"],
    ["Edit", "a.md", "edit"],
    ["MultiEdit", "a.md", "edit"],
    ["Write", "a.md", "write"],
    ["Glob", "*.md", "search"],
    ["Grep", "word", "search"],
    ["Bash", "python3 tools/check.py", "check"],
    ["command_execution", '/bin/bash -lc "python3 tools/check.py"', "check"],
    ["command_execution", "cat a.md", "read"],
    ["command_execution", "cat tools/check.py", "read"],
    ["command_execution", "sed -n '1,10p' a.md", "read"],
    ["command_execution", "ls notes", "read"],
    ["command_execution", "rg word .", "search"],
    ["command_execution", '/bin/bash -lc "pwd && rg --files"', "search"],
    ["command_execution", "echo check", "other"],
    ["command_execution", "echo rg", "other"],
    ["unknown", "", "other"],
  ])("classifies %s %s as %s", (name, input, kind) => {
    expect(toolKind(name, input)).toBe(kind);
  });

  it("recognizes arbitrary configured check commands exactly", () => {
    expect(
      runToolKind("Bash", "python3 scripts/verify.py", ["Bash(python3 scripts/verify.py)"]),
    ).toBe("check");
    expect(
      runToolKind("Bash", "python3 scripts/verify.py --other", ["Bash(python3 scripts/verify.py)"]),
    ).toBe("other");
  });
});

describe("retryTime", () => {
  const now = Date.parse("2026-10-20T12:00:00Z");

  it.each([
    ["Try again at 2026-10-21T12:30:00Z.", "2026-10-21T12:30:00.000Z"],
    ["Limit resets at 2026-10-21T12:30:00+02:00", "2026-10-21T10:30:00.000Z"],
    ["Try again in 10 minutes", "2026-10-20T12:10:00.000Z"],
    ["Try again in 1.5 hours", "2026-10-20T13:30:00.000Z"],
    ["Resets in 30 seconds", "2026-10-20T12:00:30.000Z"],
    ["Usage limit · resets 5pm (UTC)", "2026-10-20T17:00:00.000Z"],
    ["Usage limit · resets 8am (UTC)", "2026-10-21T08:00:00.000Z"],
    ["Usage limit · resets 5pm (Europe/Rome)", "2026-10-20T15:00:00.000Z"],
    ["Usage limit · resets 8am (America/New_York)", "2026-10-21T12:00:00.000Z"],
    ["Usage limit · resets 12am (UTC)", "2026-10-21T00:00:00.000Z"],
    ["Usage limit · resets 99pm (UTC)", null],
    ["Usage limit · resets 5pm (Bad/Timezone)", null],
    ["Usage limit reached", null],
    ["Unknown error", null],
  ])("parses %s", (message, expected) => {
    expect(retryTime(message, now)).toBe(expected);
  });
});
