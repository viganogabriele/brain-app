import { toolEnvironment } from "./environment.ts";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export interface SpawnResult {
  code: number | null;
  stderr: string;
  error: Error | null;
}

interface SpawnedAgent {
  lines: AsyncIterable<string>;
  result: Promise<SpawnResult>;
  stop: () => void;
}

export function spawnAgent(options: {
  bin: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  signal: AbortSignal;
  input?: string;
  timeoutMs?: number;
}): SpawnedAgent {
  const child = spawn(options.bin, options.args, {
    cwd: options.cwd,
    env: options.env ?? toolEnvironment(),
    shell: false,
    detached: true,
    stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
  });

  let stderr = Buffer.alloc(0);
  let error: Error | null = null;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  function kill(signal: NodeJS.Signals): void {
    if (child.pid) {
      try {
        process.kill(-child.pid, signal);
      } catch (cause) {
        if (!(cause instanceof Error && "code" in cause && cause.code === "ESRCH")) {
          child.kill(signal);
        }
      }
    }
  }

  function stop(): void {
    if (closed || killTimer) {
      return;
    }

    kill("SIGTERM");
    killTimer = setTimeout(() => kill("SIGKILL"), 3000);
    killTimer.unref();
  }

  child.stderr?.on("data", (chunk: Buffer) => {
    stderr = Buffer.concat([stderr, chunk]).subarray(-4096);
  });
  child.on("error", (cause) => {
    error = cause;
  });
  child.stdin?.on("error", (cause: NodeJS.ErrnoException) => {
    if (cause.code !== "EPIPE") {
      error = cause;
    }
  });

  const result = new Promise<SpawnResult>((resolve) => {
    child.once("close", (code) => {
      closed = true;
      clearTimeout(deadline);
      clearTimeout(killTimer);
      // A CLI may exit while children remain alive in its process group.
      kill("SIGKILL");
      options.signal.removeEventListener("abort", stop);
      resolve({ code, stderr: stderr.toString("utf8"), error });
    });
  });

  async function* lines(): AsyncIterable<string> {
    if (child.stdout) {
      yield* createInterface({ input: child.stdout, crlfDelay: Infinity });
    }
  }

  const deadline = setTimeout(
    () => {
      error = new Error("Agent run timed out");
      stop();
    },
    options.timeoutMs ?? 20 * 60_000,
  );

  deadline.unref();

  options.signal.addEventListener("abort", stop, { once: true });

  if (options.signal.aborted) {
    stop();
  } else if (options.input !== undefined) {
    child.stdin?.end(options.input);
  }

  return { lines: lines(), result, stop };
}

export function missingBinary(result: SpawnResult): boolean {
  return result.error !== null && "code" in result.error && result.error.code === "ENOENT";
}

export function exitMessage(result: SpawnResult): string {
  return (
    result.stderr.trim() ||
    result.error?.message ||
    `Agent exited without a result (code ${result.code})`
  );
}
