import { spawn } from "node:child_process";
import { resolve as resolvePath } from "node:path";

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function git(
  cwd: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; input?: string; timeoutMs?: number } = {},
): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd,
      env: {
        ...process.env,
        ...options.env,
        // A vault without its own repository must never read or commit its parent's history.
        GIT_CEILING_DIRECTORIES: resolvePath(cwd, ".."),
        GIT_TERMINAL_PROMPT: "0",
        LC_ALL: "C",
        GIT_SSH_COMMAND: `${options.env?.GIT_SSH_COMMAND ?? process.env.GIT_SSH_COMMAND ?? "ssh"} -o BatchMode=yes -o ConnectTimeout=15`,
      },
      stdio: "pipe",
      detached: true,
    });

    const timer = setTimeout(() => {
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
    }, options.timeoutMs ?? 60_000);

    timer.unref();
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({
        code: code ?? 1,
        stdout,
        stderr: signal ? `${stderr}\ngit terminated by ${signal}` : stderr,
      });
    });
    child.stdin.end(options.input);
  });
}
