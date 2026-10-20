#!/usr/bin/env node
import { spawn } from "node:child_process";
import { readFileSync, writeSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";

if (process.env.AGENT_PID) {
  await writeFile(process.env.AGENT_PID, String(process.pid));
}

if (process.env.AGENT_STDIN) {
  await writeFile(process.env.AGENT_STDIN, readFileSync(0, "utf8"));
}

if (process.env.AGENT_IGNORE_TERM) {
  process.on("SIGTERM", () => {});
}

if (process.env.AGENT_CHILD_PID) {
  spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { writeFileSync } from "node:fs";
    process.on("SIGTERM", () => {});
    writeFileSync(process.env.AGENT_CHILD_PID, String(process.pid));
    setInterval(() => {}, 1000);
  `,
    ],
    { stdio: process.env.AGENT_CHILD_IGNORE_STDIO ? "ignore" : "inherit" },
  );
}

if (process.env.AGENT_FIXTURE) {
  const fixture = await readFile(process.env.AGENT_FIXTURE, "utf8");
  writeSync(1, fixture);
}

if (process.env.AGENT_STDERR) {
  writeSync(2, process.env.AGENT_STDERR);
}

if (process.env.AGENT_WAIT) {
  await setTimeout(Number(process.env.AGENT_WAIT));
  writeSync(1, '{"type":"assistant","message":{"content":[{"type":"text","text":"late"}]}}\n');
}

process.exitCode = Number(process.env.AGENT_EXIT ?? 0);
