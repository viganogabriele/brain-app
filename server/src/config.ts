import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { RevisionSchema } from "@brain/shared";
import { z } from "zod";

/** Environment configuration (SPEC §7). */
const EnvSchema = z.object({
  VAULT_PATH: z.string().min(1, "VAULT_PATH is required: the path of the vault's git clone"),
  DATA_PATH: z.string().default("./data"),
  GIT_REMOTE: z.string().optional(),
  /** The vault repository to clone on first start (e.g. git@github.com:you/vault.git). */
  VAULT_REPO: z.string().optional(),
  GIT_AUTHOR_NAME: z.string().optional(),
  GIT_AUTHOR_EMAIL: z.string().optional(),
  ALLOWED_USER: z.string().optional(),
  TZ: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  HOST: z.string().default("127.0.0.1"),
  /** Directory of the built web app to serve; unset in development (Vite serves it). */
  WEB_DIST: z.string().optional(),
  /** How requests are authenticated; defaults to `tailscale` when ALLOWED_USER is set, else `none`. */
  AUTH_MODE: z.enum(["oidc", "tailscale", "none"]).optional(),
  /** The address the app is reached at, e.g. https://brain.example.com (required for `oidc` and `tailscale`). */
  PUBLIC_URL: z.string().optional(),
  OIDC_ISSUER_URL: z.string().optional(),
  OIDC_CLIENT_ID: z.string().optional(),
  OIDC_CLIENT_SECRET: z.string().optional(),
  OIDC_SCOPES: z.string().default("openid profile email groups"),
  OIDC_ALLOWED_SUBJECTS: z.string().default(""),
  OIDC_ALLOWED_EMAILS: z.string().default(""),
  OIDC_ALLOWED_GROUPS: z.string().default(""),
  SESSION_SECRET: z.string().optional(),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(43_200).default(10_080),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(2160).default(168),
  /** Read X-Forwarded-For / -Proto / -Host only from a reverse proxy you run in front of the app. */
  TRUST_PROXY: z.enum(["true", "false", "1", "0", ""]).default("false"),
  /** Server-configured vault check command; overrides `.brain/schema.json` `check`. */
  BRAIN_CHECK_COMMAND: z.string().optional(),
  /** Opt-in: execute the `check` command declared inside the vault's `.brain/schema.json`. */
  ALLOW_VAULT_CHECK: z.enum(["true", "false", "1", "0", ""]).default("false"),
  /** Optional GitHub personal access token for the GitHub activity widget. */
  GH_TOKEN: z.string().optional(),
  GITHUB_TOKEN: z.string().optional(),
  /** Opt-in host updater: read-only absolute directory containing host-written `status.json`. */
  UPDATER_STATUS_DIR: z.string().optional(),
  /** Opt-in host updater: writable absolute directory for one coalesced `request.json` marker. */
  UPDATER_REQUEST_DIR: z.string().optional(),
  /** Optional running build/commit revision (e.g. git SHA) shown in deployment status. */
  BRAIN_REVISION: z.string().optional(),
  /** Tests only: a fixed "now" (ISO date-time) for Today and the agenda. Refused unless AUTH_MODE=none. */
  BRAIN_FIXED_NOW: z.iso.datetime().optional(),
});

export interface UpdaterConfig {
  statusDir: string;
  requestDir: string;
}

export interface OidcConfig {
  publicUrl: URL;
  issuer: URL;
  clientId: string;
  clientSecret: string;
  scopes: string;
  allowedSubjects: string[];
  allowedEmails: string[];
  allowedGroups: string[];
  sessionSecret: string;
  sessionIdleMs: number;
  sessionAbsoluteMs: number;
}

export type AuthConfig =
  | { mode: "none" }
  | { mode: "tailscale"; allowedUser: string }
  | ({ mode: "oidc" } & OidcConfig);

export interface Config {
  vaultPath: string;
  dataPath: string;
  gitRemote: string | null;
  vaultRepo: string | null;
  gitAuthor: { name: string; email: string } | null;
  allowedUser: string | null;
  timezone: string;
  port: number;
  host: string;
  webDist: string | null;
  auth: AuthConfig;
  /** The app's own origin when PUBLIC_URL is set: the Host and Origin it accepts. */
  publicUrl: URL | null;
  trustProxy: boolean;
  checkCommand: string | null;
  allowVaultCheck: boolean;
  githubToken: string | null;
  updater: UpdaterConfig | null;
  revision: string | null;
  fixedNow: Date | null;
}

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "::1"];

function list(value: string): string[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
}

/** The path with the symbolic links in its existing part resolved. */
function realPath(path: string): string {
  if (existsSync(path)) return realpathSync(path);

  return dirname(path) === path ? path : join(realPath(dirname(path)), basename(path));
}

function isWithin(directory: string, path: string): boolean {
  const from = relative(directory, path);

  return from !== ".." && !from.startsWith(`..${sep}`) && !isAbsolute(from);
}

/** Everything in the vault is committed and pushed by the sync, whatever wrote it. */
function vaultProblems(parsed: ParsedEnv, updater: UpdaterConfig | null): string[] {
  const vault = realPath(resolve(parsed.VAULT_PATH));

  const directories = {
    DATA_PATH: resolve(parsed.DATA_PATH),
    UPDATER_STATUS_DIR: updater?.statusDir,
    UPDATER_REQUEST_DIR: updater?.requestDir,
  };

  const problems = Object.entries(directories).flatMap(([name, path]) =>
    path !== undefined && isWithin(vault, realPath(path))
      ? [
          `${name} must be outside VAULT_PATH: the app commits and pushes every file in the vault, app.db included`,
        ]
      : [],
  );

  for (const name of ["VAULT_REPO", "GIT_REMOTE"] as const) {
    const address = parsed[name]?.trim() ?? "";

    if (/^https?:\/\/[^/]*@/i.test(address))
      problems.push(
        `${name} must not contain a user name, password or token: they would end up in the logs and in .git/config. Use an SSH deploy key (git@…) or a git credential helper`,
      );

    // `scheme://…`, or `helper::…` for a remote helper. Git knows the schemes only in lower case.
    const scheme = /^[a-z][a-z0-9+.-]*:(?:\/\/|:)/i.exec(address)?.[0];

    if (scheme !== undefined && !["ssh://", "https://", "file://"].includes(scheme))
      problems.push(
        `${name} must start with ssh://, https:// or file://, or be written like git@host:path. The app does not let git use anything else`,
      );
  }

  return problems;
}

/** Whether the shell command names a file or folder in the vault (it runs from the vault's root). */
export function runsVaultFile(command: string, vaultPath: string): boolean {
  return command.split(/[\s;|&()<>"'`=]+/).some((word) => {
    const path = resolve(vaultPath, word);

    return (
      path !== vaultPath && isWithin(vaultPath, path) && (word.includes("/") || existsSync(path))
    );
  });
}

function isLoopbackUrl(value: string): boolean {
  return URL.canParse(value) && isLoopbackHost(new URL(value).hostname.replace(/^\[|\]$/g, ""));
}

function httpsUrl(name: string, value: string | undefined, problems: string[]): URL | null {
  if (!value?.trim()) {
    problems.push(`${name} is required with AUTH_MODE=oidc`);

    return null;
  }

  try {
    const url = new URL(value.trim());

    if (url.protocol !== "https:")
      problems.push(`${name} must be an https:// URL (got ${url.origin})`);

    return url;
  } catch {
    problems.push(`${name} is not a valid URL`);

    return null;
  }
}

type ParsedEnv = z.infer<typeof EnvSchema>;

function oidcConfig(parsed: ParsedEnv, problems: string[]): OidcConfig | null {
  const publicUrl = httpsUrl("PUBLIC_URL", parsed.PUBLIC_URL, problems);
  const issuer = httpsUrl("OIDC_ISSUER_URL", parsed.OIDC_ISSUER_URL, problems);
  const clientId = emptyToNull(parsed.OIDC_CLIENT_ID);
  const clientSecret = emptyToNull(parsed.OIDC_CLIENT_SECRET);
  const sessionSecret = emptyToNull(parsed.SESSION_SECRET);
  const allowedSubjects = list(parsed.OIDC_ALLOWED_SUBJECTS);
  const allowedEmails = list(parsed.OIDC_ALLOWED_EMAILS).map((email) => email.toLowerCase());
  const allowedGroups = list(parsed.OIDC_ALLOWED_GROUPS);

  if (!clientId) problems.push("OIDC_CLIENT_ID is required with AUTH_MODE=oidc");

  if (!clientSecret) problems.push("OIDC_CLIENT_SECRET is required with AUTH_MODE=oidc");

  if (!sessionSecret || sessionSecret.length < 32)
    problems.push("SESSION_SECRET must be at least 32 characters (try: openssl rand -base64 48)");

  if (allowedSubjects.length + allowedEmails.length + allowedGroups.length === 0)
    problems.push(
      "Set OIDC_ALLOWED_SUBJECTS, OIDC_ALLOWED_EMAILS or OIDC_ALLOWED_GROUPS: signing in to the provider is not enough",
    );

  if (publicUrl && publicUrl.pathname !== "/")
    problems.push("PUBLIC_URL must be an origin without a path, e.g. https://brain.example.com");

  if (!publicUrl || !issuer || !clientId || !clientSecret || !sessionSecret) return null;

  return {
    publicUrl: new URL(publicUrl.origin),
    issuer,
    clientId,
    clientSecret,
    scopes: parsed.OIDC_SCOPES,
    allowedSubjects,
    allowedEmails,
    allowedGroups,
    sessionSecret,
    sessionIdleMs: parsed.SESSION_IDLE_MINUTES * 60_000,
    sessionAbsoluteMs: parsed.SESSION_ABSOLUTE_HOURS * 3_600_000,
  };
}

function authConfig(parsed: ParsedEnv): AuthConfig {
  const problems: string[] = [];
  const allowedUser = emptyToNull(parsed.ALLOWED_USER);
  const mode = parsed.AUTH_MODE ?? (allowedUser ? "tailscale" : "none");
  const loopback = LOOPBACK_HOSTS.includes(parsed.HOST);
  let auth: AuthConfig | null = null;

  if (mode === "none") {
    if (!loopback)
      problems.push(
        `HOST=${parsed.HOST} is not a loopback address: set AUTH_MODE=oidc (or tailscale with ALLOWED_USER). Without authentication the app only listens on 127.0.0.1`,
      );

    // These describe a server that others can reach. A forgotten AUTH_MODE must not open it to everyone.
    const published = [
      parsed.PUBLIC_URL?.trim() && !isLoopbackUrl(parsed.PUBLIC_URL.trim())
        ? "a PUBLIC_URL that is not a loopback address"
        : null,
      isTrue(parsed.TRUST_PROXY) ? "TRUST_PROXY=true" : null,
      ...(["OIDC_ISSUER_URL", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET"] as const).filter((name) =>
        emptyToNull(parsed[name]),
      ),
    ].filter((setting) => setting !== null);

    if (published.length > 0)
      problems.push(
        `AUTH_MODE is ${parsed.AUTH_MODE ? "none" : "not set, so there is no sign-in"}, but the configuration has ${published.join(", ")}: set AUTH_MODE=oidc (or tailscale with ALLOWED_USER), or remove them`,
      );
    auth = { mode: "none" };
  } else if (mode === "tailscale") {
    if (!allowedUser) problems.push("ALLOWED_USER is required with AUTH_MODE=tailscale");

    if (!emptyToNull(parsed.PUBLIC_URL))
      problems.push(
        "PUBLIC_URL is required with AUTH_MODE=tailscale: the address Tailscale Serve gives the app, e.g. https://machine.tailnet.ts.net",
      );

    // Only Tailscale Serve may set Tailscale-User-Login. Behind another proxy (Caddy) anyone on the
    // internet could send it.
    if (isTrue(parsed.TRUST_PROXY))
      problems.push(
        "AUTH_MODE=tailscale cannot be used with TRUST_PROXY=true: behind a public proxy the Tailscale-User-Login header can be forged. Use AUTH_MODE=oidc, or the Tailscale setup (deploy/compose.tailscale.yaml)",
      );

    if (allowedUser) auth = { mode: "tailscale", allowedUser };
  } else {
    const oidc = oidcConfig(parsed, problems);

    if (oidc) auth = { mode: "oidc", ...oidc };
  }

  if (problems.length > 0 || !auth)
    throw new Error(`Invalid configuration:\n- ${problems.join("\n- ")}`);

  return auth;
}

function isTrue(value: string): boolean {
  return value === "true" || value === "1";
}

function emptyToNull(value: string | undefined): string | null {
  return value === undefined || value.trim() === "" ? null : value.trim();
}

function absoluteDirectory(name: string, value: string, problems: string[]): string | null {
  if (value.includes("\0") || !isAbsolute(value) || value.split("/").includes("..")) {
    problems.push(`${name} must be a normalized absolute directory path`);

    return null;
  }

  const normalized = resolve(value);

  if (normalized === "/") {
    problems.push(`${name} must not be the root directory`);

    return null;
  }

  return normalized;
}

function isSeparateDirectories(a: string, b: string): boolean {
  const ab = relative(a, b);
  const ba = relative(b, a);

  return (
    ab !== "" &&
    ba !== "" &&
    (ab === ".." || ab.startsWith("../")) &&
    (ba === ".." || ba.startsWith("../"))
  );
}

function updaterConfig(parsed: ParsedEnv, problems: string[]): UpdaterConfig | null {
  const rawStatus = emptyToNull(parsed.UPDATER_STATUS_DIR);
  const rawRequest = emptyToNull(parsed.UPDATER_REQUEST_DIR);

  if (!rawStatus && !rawRequest) return null;

  if (!rawStatus || !rawRequest) {
    problems.push(
      "Set both UPDATER_STATUS_DIR and UPDATER_REQUEST_DIR to enable updater integration",
    );

    return null;
  }

  const statusDir = absoluteDirectory("UPDATER_STATUS_DIR", rawStatus, problems);
  const requestDir = absoluteDirectory("UPDATER_REQUEST_DIR", rawRequest, problems);

  if (!statusDir || !requestDir) return null;

  if (!isSeparateDirectories(statusDir, requestDir)) {
    problems.push(
      "UPDATER_STATUS_DIR and UPDATER_REQUEST_DIR must be separate, non-overlapping directories",
    );

    return null;
  }

  return { statusDir, requestDir };
}

function parseRevision(parsed: ParsedEnv, problems: string[]): string | null {
  const raw = emptyToNull(parsed.BRAIN_REVISION);

  if (!raw) return null;

  const validated = RevisionSchema.safeParse(raw);

  if (!validated.success) {
    problems.push("BRAIN_REVISION must contain 1-64 characters from [0-9A-Za-z._-]");

    return null;
  }

  return validated.data;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = EnvSchema.safeParse(env);

  if (!result.success)
    throw new Error(
      `Invalid configuration:\n- ${result.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("\n- ")}`,
    );

  const parsed = result.data;
  const name = emptyToNull(parsed.GIT_AUTHOR_NAME);
  const email = emptyToNull(parsed.GIT_AUTHOR_EMAIL);

  const auth = authConfig(parsed);
  const extraProblems: string[] = [];
  const updater = updaterConfig(parsed, extraProblems);
  const revision = parseRevision(parsed, extraProblems);

  extraProblems.push(...vaultProblems(parsed, updater));

  let publicUrl: URL | null = null;

  if (auth.mode === "oidc") {
    publicUrl = auth.publicUrl;
  } else if (emptyToNull(parsed.PUBLIC_URL)) {
    const parsedUrl = httpsUrl("PUBLIC_URL", parsed.PUBLIC_URL, extraProblems);

    if (parsedUrl) publicUrl = new URL(parsedUrl.origin);
  }

  if (extraProblems.length > 0)
    throw new Error(`Invalid configuration:\n- ${extraProblems.join("\n- ")}`);

  return {
    vaultPath: resolve(parsed.VAULT_PATH),
    dataPath: resolve(parsed.DATA_PATH),
    // Cloning from VAULT_REPO names its remote `origin` unless GIT_REMOTE says otherwise.
    gitRemote: emptyToNull(parsed.GIT_REMOTE) ?? (emptyToNull(parsed.VAULT_REPO) ? "origin" : null),
    vaultRepo: emptyToNull(parsed.VAULT_REPO),
    gitAuthor: name && email ? { name, email } : null,
    allowedUser: auth.mode === "tailscale" ? auth.allowedUser : null,
    timezone: emptyToNull(parsed.TZ) ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    port: parsed.PORT,
    host: parsed.HOST,
    webDist: emptyToNull(parsed.WEB_DIST),
    auth,
    publicUrl,
    trustProxy: isTrue(parsed.TRUST_PROXY),
    checkCommand: emptyToNull(parsed.BRAIN_CHECK_COMMAND),
    allowVaultCheck: isTrue(parsed.ALLOW_VAULT_CHECK),
    githubToken: emptyToNull(parsed.GH_TOKEN) ?? emptyToNull(parsed.GITHUB_TOKEN),
    updater,
    revision,
    fixedNow:
      parsed.BRAIN_FIXED_NOW && auth.mode === "none" ? new Date(parsed.BRAIN_FIXED_NOW) : null,
  };
}

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.includes(host);
}
