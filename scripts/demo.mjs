import { spawn, execFile } from "node:child_process";
import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = resolve(import.meta.dirname, "..");
const demoPath = resolve(root, "data/demo");
const vault = resolve(demoPath, "vault");

await rm(demoPath, { recursive: true, force: true });

await mkdir(vault, { recursive: true });

await cp(resolve(root, "examples/vault"), vault, { recursive: true });

for (const args of [
  ["init", "-b", "main"],
  ["add", "-A"],
  ["commit", "-m", "external: demo vault"],
]) {
  await run("git", args, { cwd: vault });
}

const children = [];
let stopping = false;

function stop() {
  if (stopping) return;
  stopping = true;

  for (const child of children) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) continue;

    if (process.platform === "win32") child.kill("SIGTERM");
    else {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch (error) {
        console.error(error);
      }
    }
  }
}

process.once("SIGINT", stop);

process.once("SIGTERM", stop);

for (const name of ["server", "web"]) {
  const child = spawn("pnpm", ["--filter", `@brain/${name}`, "dev"], {
    cwd: root,
    stdio: "inherit",
    detached: process.platform !== "win32",
    env: { ...process.env, VAULT_PATH: vault, DATA_PATH: demoPath },
  });

  children.push(child);
  child.on("error", (error) => {
    console.error(error);
    process.exitCode = 1;
    stop();
  });
  child.on("exit", (code) => {
    if (!stopping) {
      process.exitCode = code ?? 1;
      stop();
    }
  });
}

console.info("Demo web app: http://localhost:5173");
