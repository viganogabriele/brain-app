import { spawn } from "node:child_process";
import { resolve as resolvePath } from "node:path";

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

const MAX_OUTPUT = 32 * 1024 * 1024;

/** What git and ssh need from the server's environment. Everything else, secrets included, stays out. */
const INHERITED =
  /^(?:PATH|HOME|XDG_CONFIG_HOME|GIT_CONFIG_(?:GLOBAL|SYSTEM|NOSYSTEM)|USER|LOGNAME|TZ|LANG|LC_\w+|TMPDIR|SSH_AUTH_SOCK|SSH_ASKPASS|DBUS_SESSION_BUS_ADDRESS|XDG_RUNTIME_DIR|GNUPGHOME|GPG_TTY|SSL_CERT_(?:FILE|DIR)|GIT_SSL_CA(?:INFO|PATH)|GIT_ASKPASS|GIT_SSH|GIT_SSH_COMMAND|GIT_(?:AUTHOR|COMMITTER)_\w+|(?:https?|no|all)_proxy|(?:HTTPS?|NO|ALL)_PROXY)$/;

/** No hook or file system monitor runs, and a pushed symlink is written as a plain file. */
const SAFE_CONFIG = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.symlinks=false",
];

function inheritedEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => INHERITED.test(name)));
}

/** Git prints remote URLs in its errors, with the token of an `https://<token>@host/` remote. */
export function redactCredentials(text: string): string {
  return text.replaceAll(/:\/\/[^\s/?#]*@/g, "://***@");
}

export function git(
  cwd: string,
  args: string[],
  options: {
    env?: NodeJS.ProcessEnv;
    input?: string;
    timeoutMs?: number;
    maxOutput?: number;
  } = {},
): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", [...SAFE_CONFIG, ...args], {
      cwd,
      env: {
        ...inheritedEnvironment(),
        ...options.env,
        // A vault without its own repository must never read or commit its parent's history.
        GIT_CEILING_DIRECTORIES: resolvePath(cwd, ".."),
        GIT_ALLOW_PROTOCOL: "ssh:https:file",
        GIT_TERMINAL_PROMPT: "0",
        LC_ALL: "C",
        GIT_SSH_COMMAND: `${options.env?.GIT_SSH_COMMAND ?? process.env.GIT_SSH_COMMAND ?? "ssh"} -o BatchMode=yes -o ConnectTimeout=15`,
      },
      stdio: "pipe",
      detached: true,
    });

    const kill = () => {
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
    };

    // Git's own messages can carry the remote's URL, and so can the arguments kept in a spawn error.
    const fail = (error: Error) => reject(new Error(redactCredentials(error.message)));
    const timer = setTimeout(kill, options.timeoutMs ?? 60_000);

    timer.unref();
    const maxOutput = options.maxOutput ?? MAX_OUTPUT;
    let size = 0;
    let stdout = "";
    let stderr = "";

    const fits = (chunk: string) => {
      size += chunk.length;

      if (size > maxOutput) kill();

      return size <= maxOutput;
    };

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (fits(chunk)) stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      if (fits(chunk)) stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") fail(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);

      if (signal) stderr += `\ngit terminated by ${signal}`;

      if (size > maxOutput) stderr += "\ngit printed too much output";
      resolve({
        code: size > maxOutput ? 1 : (code ?? 1),
        stdout: redactCredentials(stdout),
        stderr: redactCredentials(stderr),
      });
    });
    child.stdin.end(options.input);
  });
}
