import { expect, it } from "vite-plus/test";
import { git } from "../../src/git/run.ts";

it("kills a hung git command and releases its caller", async () => {
  const started = Date.now();
  const result = await git("/tmp", ["-c", "alias.hang=!sleep 60", "hang"], { timeoutMs: 50 });
  expect(result.code).not.toBe(0);
  expect(result.stderr).toContain("SIGKILL");
  expect(Date.now() - started).toBeLessThan(3000);
});
