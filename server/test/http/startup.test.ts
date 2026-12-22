import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, rm, stat, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vite-plus/test";
import { z } from "zod";

import { SessionStore } from "../../src/auth/sessions.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

const MAIN = join(import.meta.dirname, "../../src/main.ts");
const SECRET = "a-session-secret-that-is-long-enough-for-tests";

async function freePort(): Promise<string> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = z.object({ port: z.number() }).parse(probe.address());
  probe.close();
  await once(probe, "close");

  return String(port);
}

/** Starts the real server, waits until it listens, visits it, stops it, and returns what it printed. */
async function startOnce(
  env: Record<string, string>,
  visit: (origin: string) => Promise<void> = async () => {},
): Promise<string> {
  const port = await freePort();

  const child = spawn(process.execPath, [MAIN], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: port, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const exit = once(child, "exit");
  let output = "";
  let visited: Promise<void> | undefined;

  const read = (chunk: Buffer) => {
    output += chunk.toString();

    if (output.includes("Brain listening"))
      visited ??= visit(`http://127.0.0.1:${port}`).finally(() => child.kill("SIGTERM"));
  };

  child.stdout.on("data", read);
  child.stderr.on("data", read);

  await exit;
  await visited;

  if (!output.includes("Brain listening")) throw new Error(output);

  return output;
}

const mode = async (path: string) => (await stat(path)).mode & 0o777;

it("keeps the data private to its user, and warns about a check command in the vault", async () => {
  const vault = await copyExampleVault();
  const root = await mkdtemp(join(tmpdir(), "brain-startup-"));
  const fresh = join(root, "fresh");
  const existing = join(root, "existing");

  try {
    const env = { VAULT_PATH: vault.root, BRAIN_CHECK_COMMAND: "true tools/check.py" };

    expect(await startOnce({ ...env, DATA_PATH: fresh })).toContain(
      "BRAIN_CHECK_COMMAND names a file inside the vault",
    );
    expect(await mode(fresh)).toBe(0o700);
    expect(await mode(join(fresh, "app.db"))).toBe(0o600);

    await mkdir(existing);
    await writeFile(join(existing, "app.db"), "");
    await chmod(existing, 0o755);
    await chmod(join(existing, "app.db"), 0o644);

    expect(
      await startOnce({ ...env, DATA_PATH: existing, BRAIN_CHECK_COMMAND: "true" }),
    ).not.toContain("BRAIN_CHECK_COMMAND");
    expect(await mode(existing)).toBe(0o700);
    expect(await mode(join(existing, "app.db"))).toBe(0o600);
  } finally {
    await vault.cleanup();
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps hiding a private file that was deleted while the server was down", async () => {
  const vault = await copyExampleVault();
  const data = await mkdtemp(join(tmpdir(), "brain-startup-"));
  const env = { VAULT_PATH: vault.root, DATA_PATH: data };

  try {
    await writeFile(join(vault.root, "notes/linked.md"), "Ask [[jonas-weber]] or [[nobody]].\n");
    await startOnce(env);
    await unlink(join(vault.root, "contacts/jonas-weber.md"));

    await startOnce(env, async (origin) => {
      const item = await (await fetch(`${origin}/api/items/notes/linked.md`)).json();
      expect(item).toMatchObject({ body: "Ask … or [[nobody]].\n" });
    });
  } finally {
    await vault.cleanup();
    await rm(data, { recursive: true, force: true });
  }
});

it("ends the sessions opened under an earlier allowlist", async () => {
  const vault = await copyExampleVault();
  const data = await mkdtemp(join(tmpdir(), "brain-startup-"));

  const env = {
    VAULT_PATH: vault.root,
    DATA_PATH: data,
    AUTH_MODE: "oidc",
    PUBLIC_URL: "https://brain.test",
    OIDC_ISSUER_URL: "https://id.test",
    OIDC_CLIENT_ID: "brain",
    OIDC_CLIENT_SECRET: "client-secret",
    SESSION_SECRET: SECRET,
  };

  const withSessions = <T>(use: (sessions: SessionStore) => T): T => {
    const sessions = new SessionStore(join(data, "app.db"), {
      secret: SECRET,
      idleMs: 3_600_000,
      absoluteMs: 3_600_000,
    });

    try {
      return use(sessions);
    } finally {
      sessions.close();
    }
  };

  try {
    await startOnce({ ...env, OIDC_ALLOWED_SUBJECTS: "ada,eve" });

    const { id } = withSessions((sessions) =>
      sessions.create({ sub: "eve", name: null, email: null, picture: null }, null),
    );

    await startOnce({ ...env, OIDC_ALLOWED_SUBJECTS: "eve,ada" });
    expect(withSessions((sessions) => sessions.isLive(id))).toBe(true);

    await startOnce({ ...env, OIDC_ALLOWED_SUBJECTS: "ada" });
    expect(withSessions((sessions) => sessions.isLive(id))).toBe(false);
  } finally {
    await vault.cleanup();
    await rm(data, { recursive: true, force: true });
  }
});
