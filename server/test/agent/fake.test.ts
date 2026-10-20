import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { AgentEvent } from "@brain/shared";
import { describe, expect, it } from "vite-plus/test";

import { createFakeProvider, type FakeStep } from "../../src/agent/fake.ts";
import { collect, request, tempDir } from "./helpers.ts";

describe("fake provider", () => {
  it("writes and deletes files before yielding the next event", async () => {
    const cwd = await tempDir();
    await writeFile(join(cwd, "old.md"), "old");

    const script: FakeStep[] = [
      { kind: "write", path: "nested/a.md", content: "# A" },
      { kind: "event", event: { type: "text", text: "written" } },
      { kind: "delete", path: "old.md" },
      { kind: "event", event: { type: "done" } },
    ];

    const agent = createFakeProvider(() => script);
    expect(agent.name).toBe("fake");
    const output: AgentEvent[] = [];

    for await (const event of agent.run(request({ cwd }))) {
      expect(await readFile(join(cwd, "nested/a.md"), "utf8")).toBe("# A");

      if (event.type === "done") {
        await expect(readFile(join(cwd, "old.md"))).rejects.toThrow();
      }

      output.push(event);
    }

    expect(output).toEqual([{ type: "text", text: "written" }, { type: "done" }]);
  });

  it("passes the request and zero-based call number to the script", async () => {
    const seen: number[] = [];
    const run = request();

    const agent = createFakeProvider((input, call) => {
      expect(input).toBe(run);
      seen.push(call);

      return [];
    }, "claude");

    await collect(agent, run);
    await collect(agent, run);
    expect(seen).toEqual([0, 1]);
    expect(agent.name).toBe("claude");
  });

  it("honours abort while waiting and prevents later file writes", async () => {
    const cwd = await tempDir();
    const controller = new AbortController();

    const agent = createFakeProvider(() => [
      { kind: "event", event: { type: "text", text: "first" } },
      { kind: "wait", ms: 10000 },
      { kind: "write", path: "late.md", content: "late" },
      { kind: "event", event: { type: "done" } },
    ]);

    const run = agent.run(request({ cwd, signal: controller.signal }));
    const iterator = run[Symbol.asyncIterator]();
    expect((await iterator.next()).value).toEqual({ type: "text", text: "first" });
    const waiting = iterator.next();
    controller.abort();
    expect(await waiting).toEqual({ done: true, value: undefined });
    await expect(readFile(join(cwd, "late.md"))).rejects.toThrow();
  });

  it("runs a wait step to completion", async () => {
    const agent = createFakeProvider(() => [
      { kind: "wait", ms: 1 },
      { kind: "event", event: { type: "done" } },
    ]);

    expect(await collect(agent)).toEqual([{ type: "done" }]);
  });

  it("does not invoke the script when already aborted", async () => {
    const agent = createFakeProvider(() => {
      throw new Error("Unexpected script invocation");
    });

    expect(await collect(agent, request({ signal: AbortSignal.abort() }))).toEqual([]);
  });

  it("rejects writes outside cwd", async () => {
    const agent = createFakeProvider(() => [
      { kind: "write", path: "../escape.md", content: "no" },
    ]);

    await expect(collect(agent, request({ cwd: await tempDir() }))).rejects.toThrow("inside cwd");
  });
});
