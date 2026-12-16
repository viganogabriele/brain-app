import { spawn } from "node:child_process";
import { toolEnvironment } from "./environment.ts";

export interface CheckRunner {
  run(command: string, cwd: string): Promise<string[]>;
}

export function createShellCheckRunner(options: { timeoutMs?: number } = {}): CheckRunner {
  return {
    run: (command, cwd) =>
      new Promise((resolve, reject) => {
        const child = spawn("sh", ["-c", command], {
          cwd,
          env: toolEnvironment(),
          detached: true,
          stdio: ["ignore", "pipe", "ignore"],
        });

        let stdout = "";
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
          if (stdout.length < 1024 * 1024) stdout += chunk.slice(0, 1024 * 1024 - stdout.length);
        });

        const timer = setTimeout(() => {
          if (child.pid) {
            try {
              process.kill(-child.pid, "SIGKILL");
            } catch {
              child.kill("SIGKILL");
            }
          }

          reject(new Error("Check command timed out"));
        }, options.timeoutMs ?? 30_000);

        timer.unref();
        child.once("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.once("close", (code, signal) => {
          clearTimeout(timer);
          const lines = stdout.split(/\r?\n/).filter((line) => line.trim() !== "");

          // A check that finds problems usually exits non-zero; only a silent failure is reported.
          if (code !== 0 && lines.length === 0) {
            lines.push(`Check command failed: ${code ?? signal ?? "unknown exit"}`);
          }

          resolve(lines);
        });
      }),
  };
}
