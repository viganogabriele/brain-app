import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { spawnAgent } from "../../src/agent/spawn.ts";
import { fixtureEnv, replay, synthetic, tempDir } from "./helpers.ts";

describe("spawnAgent", () => {
  it("buffers lines, includes the final unterminated line and retains only 4 KB of stderr", async () => {
    const fixture = await synthetic(["first", "second"]);

    const child = spawnAgent({
      bin: replay,
      args: [],
      cwd: await tempDir(),
      signal: new AbortController().signal,
      env: fixtureEnv(undefined, {
        AGENT_FIXTURE: fixture,
        AGENT_STDERR: `${"x".repeat(5000)}tail`,
        AGENT_EXIT: "7",
      }),
    });

    const lines: string[] = [];

    for await (const line of child.lines) {
      lines.push(line);
    }

    expect(lines).toEqual(["first", "second"]);
    expect(await child.result).toEqual({ code: 7, stderr: `${"x".repeat(4092)}tail`, error: null });
  });

  it("does not interpret shell metacharacters in arguments", async () => {
    const cwd = await tempDir();

    const child = spawnAgent({
      bin: replay,
      args: ["; touch injected"],
      cwd,
      signal: new AbortController().signal,
    });

    for await (const line of child.lines) {
      throw new Error(`Unexpected output: ${line}`);
    }

    expect((await child.result).code).toBe(0);
    await expect(readFile(join(cwd, "injected"))).rejects.toThrow();
  });

  it("still kills descendants when the parent exits before escalation", async () => {
    const cwd = await tempDir();
    const childPidPath = join(cwd, "child-pid");
    const controller = new AbortController();

    const child = spawnAgent({
      bin: replay,
      args: [],
      cwd,
      signal: controller.signal,
      env: fixtureEnv("claude-success.jsonl", {
        AGENT_CHILD_PID: childPidPath,
        AGENT_CHILD_IGNORE_STDIO: "1",
        AGENT_WAIT: "10000",
      }),
    });

    const iterator = child.lines[Symbol.asyncIterator]();
    await iterator.next();

    try {
      await expect.poll(async () => readFile(childPidPath, "utf8")).toMatch(/^\d+$/);
      const descendantPid = Number(await readFile(childPidPath, "utf8"));
      controller.abort();
      await child.result;
      await expect
        .poll(
          async () => {
            try {
              const stat = await readFile(`/proc/${descendantPid}/stat`, "utf8");

              return /\) Z /.test(stat);
            } catch {
              return true;
            }
          },
          { timeout: 5000 },
        )
        .toBe(true);
    } finally {
      controller.abort();
      await child.result;
      await iterator.return?.();
    }
  });

  it("escalates to SIGKILL after 3 seconds and kills the process group", async () => {
    const cwd = await tempDir();
    const pidPath = join(cwd, "pid");
    const childPidPath = join(cwd, "child-pid");
    const controller = new AbortController();

    const child = spawnAgent({
      bin: replay,
      args: [],
      cwd,
      signal: controller.signal,
      env: fixtureEnv("claude-success.jsonl", {
        AGENT_PID: pidPath,
        AGENT_CHILD_PID: childPidPath,
        AGENT_IGNORE_TERM: "1",
        AGENT_WAIT: "10000",
      }),
    });

    const iterator = child.lines[Symbol.asyncIterator]();
    await iterator.next();

    try {
      await expect.poll(async () => readFile(childPidPath, "utf8")).toMatch(/^\d+$/);
      const parentPid = Number(await readFile(pidPath, "utf8"));
      const descendantPid = Number(await readFile(childPidPath, "utf8"));
      const start = Date.now();
      controller.abort();
      expect((await child.result).code).toBeNull();
      expect(Date.now() - start).toBeGreaterThanOrEqual(2900);
      expect(() => process.kill(parentPid, 0)).toThrow();
      await expect
        .poll(() => {
          try {
            process.kill(descendantPid, 0);

            return false;
          } catch {
            return true;
          }
        })
        .toBe(true);
    } finally {
      controller.abort();
      await child.result;
      await iterator.return?.();
    }
  });
});
