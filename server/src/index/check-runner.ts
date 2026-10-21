import { cp, copyFile, lstat, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { toolEnvironment } from "../agent/environment.ts";
import { spawn } from "node:child_process";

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

/** Run trusted code against candidate Markdown without executing candidate scripts or configuration. */
export function createWorktreeCheckRunner(trustedRoot: string): CheckRunner {
  const shell = createShellCheckRunner();

  return {
    async run(command, candidateRoot) {
      const directory = await mkdtemp(join(tmpdir(), "brain-check-"));
      const snapshot = join(directory, "vault");

      try {
        await cp(trustedRoot, snapshot, {
          recursive: true,
          filter: async (path) =>
            basename(path) !== ".git" && !(await lstat(path)).isSymbolicLink(),
        });

        for (const path of await markdownPaths(snapshot)) await rm(join(snapshot, path));

        for (const path of await markdownPaths(candidateRoot)) {
          const destination = join(snapshot, path);
          await mkdir(dirname(destination), { recursive: true });
          await copyFile(join(candidateRoot, path), destination);
        }

        return await shell.run(command, snapshot);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}

async function markdownPaths(root: string, folder = ""): Promise<string[]> {
  const paths: string[] = [];

  for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const path = join(folder, entry.name);

    if (entry.isDirectory()) paths.push(...(await markdownPaths(root, path)));
    else if (entry.isFile() && entry.name.endsWith(".md")) paths.push(path);
  }

  return paths;
}
