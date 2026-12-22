import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { createShellCheckRunner } from "../../src/index/check-runner.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "brain-check-"));
});

afterEach(async () => rm(dir, { recursive: true, force: true }));

/** Records when it starts and ends, so that overlapping runs show up in the file. */
const check = (name: string) =>
  `echo 'start ${name}' >> log; sleep 0.1; echo 'end ${name}' >> log; echo '${name}'`;

const log = async () => (await readFile(join(dir, "log"), "utf8")).trim().split("\n");

it("runs one check at a time and one follow-up for every request made meanwhile", async () => {
  const runner = createShellCheckRunner();

  const results = await Promise.all(
    ["first", "second", "third", "last"].map((name) => runner.run(check(name), dir)),
  );

  expect(results).toEqual([["first"], ["last"], ["last"], ["last"]]);
  expect(await log()).toEqual(["start first", "end first", "start last", "end last"]);
  expect(await runner.run("echo again", dir)).toEqual(["again"]);
});

it("joins the follow-up when asked again the moment a run ends", async () => {
  const runner = createShellCheckRunner();
  const again = runner.run(check("first"), dir).then(() => runner.run(check("third"), dir));
  const second = runner.run(check("second"), dir);
  await Promise.all([again, second]);
  const lines = await log();
  expect(lines.filter((_, at) => at % 2 === 0).every((line) => line.startsWith("start"))).toBe(
    true,
  );
  expect(lines.filter((_, at) => at % 2 === 1).every((line) => line.startsWith("end"))).toBe(true);
});

it("runs the follow-up after a check that timed out", async () => {
  const runner = createShellCheckRunner({ timeoutMs: 300 });
  const hung = runner.run("sleep 60", dir);
  const followUp = runner.run("echo done", dir);
  await expect(hung).rejects.toThrow("timed out");
  expect(await followUp).toEqual(["done"]);
});
