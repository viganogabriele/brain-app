import { resolve } from "node:path";

import { z } from "zod";

/** Environment configuration (SPEC §7). */
const EnvSchema = z.object({
  VAULT_PATH: z.string().min(1, "VAULT_PATH is required: the path of the vault's git clone"),
  DATA_PATH: z.string().default("./data"),
  GIT_REMOTE: z.string().optional(),
  GIT_AUTHOR_NAME: z.string().optional(),
  GIT_AUTHOR_EMAIL: z.string().optional(),
  ALLOWED_USER: z.string().optional(),
  AGENT_PROVIDERS: z.string().default("claude,codex"),
  CLAUDE_MODEL: z.string().default("sonnet"),
  CLAUDE_DEEP_MODEL: z.string().default("opus"),
  CODEX_MODEL: z.string().optional(),
  AGENT_REVIEW: z.enum(["guarded", "always"]).default("guarded"),
  TZ: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  HOST: z.string().default("127.0.0.1"),
  /** Directory of the built web app to serve; unset in development (Vite serves it). */
  WEB_DIST: z.string().optional(),
});

export interface Config {
  vaultPath: string;
  dataPath: string;
  gitRemote: string | null;
  gitAuthor: { name: string; email: string } | null;
  allowedUser: string | null;
  agentProviders: string[];
  claudeModel: string;
  claudeDeepModel: string;
  codexModel: string | null;
  agentReview: "guarded" | "always";
  timezone: string;
  port: number;
  host: string;
  webDist: string | null;
}

function emptyToNull(value: string | undefined): string | null {
  return value === undefined || value.trim() === "" ? null : value.trim();
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.parse(env);
  const name = emptyToNull(parsed.GIT_AUTHOR_NAME);
  const email = emptyToNull(parsed.GIT_AUTHOR_EMAIL);

  if (!emptyToNull(parsed.ALLOWED_USER) && !["127.0.0.1", "localhost", "::1"].includes(parsed.HOST))
    throw new Error("ALLOWED_USER is required when HOST is not loopback");

  return {
    vaultPath: resolve(parsed.VAULT_PATH),
    dataPath: resolve(parsed.DATA_PATH),
    gitRemote: emptyToNull(parsed.GIT_REMOTE),
    gitAuthor: name && email ? { name, email } : null,
    allowedUser: emptyToNull(parsed.ALLOWED_USER),
    agentProviders: parsed.AGENT_PROVIDERS.split(",")
      .map((provider) => provider.trim())
      .filter((provider) => provider !== ""),
    claudeModel: parsed.CLAUDE_MODEL,
    claudeDeepModel: parsed.CLAUDE_DEEP_MODEL,
    codexModel: emptyToNull(parsed.CODEX_MODEL),
    agentReview: parsed.AGENT_REVIEW,
    timezone: emptyToNull(parsed.TZ) ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    port: parsed.PORT,
    host: parsed.HOST,
    webDist: emptyToNull(parsed.WEB_DIST),
  };
}
