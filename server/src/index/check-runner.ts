import { spawn } from "node:child_process";
import { toolEnvironment } from "./environment.ts";

export interface CheckRunner {
  run(command: string, cwd: string): Promise<string[]>;
}

function runCheck(command: string, cwd: string, timeoutMs: number): Promise<string[]> {
  return new Promise((resolve, reject) => {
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
    }, timeoutMs);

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
  });
}

/**
 * Runs one check at a time. Requests made during a run share a single follow-up run, which starts when
 * the current one ends and uses the latest command.
 */
export function createShellCheckRunner(options: { timeoutMs?: number } = {}): CheckRunner {
  let running: Promise<string[]> | null = null;
  let next: { command: string; cwd: string } | null = null;
  let followUp: Promise<string[]> = Promise.resolve([]);

  function start(command: string, cwd: string): Promise<string[]> {
    const run = runCheck(command, cwd, options.timeoutMs ?? 30_000).finally(() => {
      running = null;
    });

    running = run;

    return run;
  }

  return {
    run(command, cwd) {
      if (next) {
        next.command = command;
        next.cwd = cwd;

        return followUp;
      }

      if (!running) return start(command, cwd);

      const queued = { command, cwd };
      next = queued;
      followUp = running
        .catch(() => {})
        .then(() => {
          next = null;

          return start(queued.command, queued.cwd);
        });

      return followUp;
    },
  };
}
