import { chmod, lstat, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { git } from "../../src/git/run.ts";
import { command, save } from "./repos.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "brain-run-"));
  await command(dir, ["init", "-q", "-b", "main"]);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const printEnvironment = ["-c", "alias.env=!env", "env"];

it("kills a hung git command and releases its caller", async () => {
  const started = Date.now();
  const result = await git("/tmp", ["-c", "alias.hang=!sleep 60", "hang"], { timeoutMs: 50 });
  expect(result.code).not.toBe(0);
  expect(result.stderr).toContain("SIGKILL");
  expect(Date.now() - started).toBeLessThan(3000);
});

it("stops a command that prints too much and reports a failure", async () => {
  const started = Date.now();

  const result = await git(dir, ["-c", "alias.flood=!yes", "flood"], { maxOutput: 100_000 });
  expect(result.code).not.toBe(0);
  expect(result.stdout.length).toBeLessThanOrEqual(100_000);
  expect(result.stderr).toContain("too much output");
  expect(Date.now() - started).toBeLessThan(3000);
});

it("gives git what it needs and none of the server's secrets", async () => {
  vi.stubEnv("SESSION_SECRET", "secret-session-value");
  vi.stubEnv("GH_TOKEN", "secret-github-value");
  vi.stubEnv("GIT_CONFIG_PARAMETERS", "'core.pager=secret-config-value'");
  vi.stubEnv("GIT_SSH_COMMAND", "ssh -i /keys/deploy");
  vi.stubEnv("GIT_AUTHOR_NAME", "Robin Example");
  vi.stubEnv("https_proxy", "http://proxy.example.test:3128");
  const { stdout } = await git(dir, printEnvironment, { env: { GIT_COMMITTER_NAME: "Morgan" } });
  expect(stdout).not.toContain("secret-");
  expect(stdout).toContain(`\nHOME=${process.env.HOME}\n`);
  expect(stdout).toContain("GIT_SSH_COMMAND=ssh -i /keys/deploy -o BatchMode=yes");
  expect(stdout).toContain("GIT_AUTHOR_NAME=Robin Example\n");
  expect(stdout).toContain("GIT_COMMITTER_NAME=Morgan\n");
  expect(stdout).toContain("https_proxy=http://proxy.example.test:3128\n");
  expect(stdout).toContain("GIT_ALLOW_PROTOCOL=ssh:https:file\n");
  expect(stdout).toContain("GIT_TERMINAL_PROMPT=0\n");
});

it.each([
  "DBUS_SESSION_BUS_ADDRESS",
  "XDG_RUNTIME_DIR",
  "GIT_SSL_CAINFO",
  "GIT_SSL_CAPATH",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "GIT_ASKPASS",
  "SSH_ASKPASS",
  "GNUPGHOME",
  "GPG_TTY",
])("passes %s on, for credential helpers, signing and private certificates", async (name) => {
  vi.stubEnv(name, "/srv/value");
  expect((await git(dir, printEnvironment)).stdout).toContain(`${name}=/srv/value\n`);
});

it("runs no hook and no file system monitor from the repository", async () => {
  const ran = join(dir, "ran");
  const script = `#!/bin/sh\necho "$0" >> '${ran}'\n`;

  for (const name of ["pre-commit", "post-commit", "monitor"]) {
    await writeFile(join(dir, ".git/hooks", name), script);
    await chmod(join(dir, ".git/hooks", name), 0o755);
  }

  await command(dir, ["config", "core.fsmonitor", join(dir, ".git/hooks/monitor")]);
  await writeFile(join(dir, "entry.md"), "base\n");
  expect((await git(dir, ["add", "entry.md"])).code).toBe(0);
  expect((await git(dir, ["commit", "-m", "base"])).code).toBe(0);
  expect((await git(dir, ["status", "--porcelain"])).stdout).toBe("");
  await expect(lstat(ran)).rejects.toThrow("ENOENT");
});

it("writes a pushed symlink as a plain file and leaves the clone clean", async () => {
  await save(dir, "entry.md", "base\n");
  await symlink("/etc/hostname", join(dir, "link.md"));
  await command(dir, ["add", "-A"]);
  await command(dir, ["commit", "-m", "external: link"]);
  const clone = join(dir, "clone");
  expect((await git(dir, ["clone", "--", dir, clone])).code).toBe(0);
  expect((await lstat(join(clone, "link.md"))).isSymbolicLink()).toBe(false);
  expect(await readFile(join(clone, "link.md"), "utf8")).toBe("/etc/hostname");
  expect((await git(clone, ["status", "--porcelain"])).stdout).toBe("");
});

it("hides the credentials of a remote URL in everything git prints", async () => {
  const url = "https://user:hunter2@host.invalid/you/vault.git";

  const failed = await git(dir, [
    "-c",
    `alias.say=!echo '${url}'; echo '${url}' >&2; false`,
    "say",
  ]);

  expect(failed.code).not.toBe(0);
  expect(failed.stdout).toBe("https://***@host.invalid/you/vault.git\n");
  expect(failed.stderr).toContain("https://***@host.invalid/you/vault.git\n");
  expect(failed.stderr).not.toContain("hunter2");

  const missing = join(dir, "missing");
  await expect(git(missing, ["clone", "--", url, "x"])).rejects.not.toHaveProperty("spawnargs");
});
