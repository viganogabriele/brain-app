import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import {
  DASHBOARD_DIR,
  THEME_PATH,
  addDays,
  dashboardPath,
  defaultHomeSource,
  defaultThemeSource,
  isCockpitPath,
  todayIn,
  type ActivityDay,
  type CockpitFile,
  type CockpitFiles,
  type CockpitRemoveRequest,
  type CockpitWriteRequest,
  type CockpitWriteResult,
} from "@brain/shared";

import type { GitQueue } from "../git/queue.ts";
import type { VaultIndex } from "../index/vault-index.ts";

import { git } from "../git/run.ts";
import {
  checkWriteTarget,
  readVaultBytes,
  vaultEntry,
  VaultPathError,
} from "../vault/safe-path.ts";
import { guessedName } from "./app-name.ts";

export type CockpitQueue = Pick<GitQueue, "blocked" | "pull" | "push" | "runAtomic">;

export interface CockpitDeps {
  root: string;
  index: VaultIndex;
  queue: CockpitQueue;
  /** `GIT_AUTHOR_NAME` when it is set: where the first name of the app comes from. */
  author: string | null;
  /** The vault's time zone (TZ): activity is counted per local day, like the rest of the app. */
  timezone: string;
  /** Called after the app wrote or removed a cockpit file. */
  changed?: () => void;
}

export type CockpitOutcome =
  | { ok: true; result: CockpitWriteResult }
  | { ok: false; status: 404 | 409 | 422 | 423; message: string };

const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

async function writeAtomic(full: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(full), { recursive: true });
  const temporary = join(dirname(full), `.${basename(full)}.${randomBytes(6).toString("hex")}.tmp`);

  try {
    await writeFile(temporary, content, { flag: "wx", mode: 0o644 });
    await rename(temporary, full);
  } catch (error) {
    await rm(temporary, { force: true });

    throw error;
  }
}

class Refused extends Error {
  readonly status: 404 | 409 | 422 | 423;

  constructor(status: 404 | 409 | 422 | 423, message: string) {
    super(message);
    this.status = status;
  }
}

export function createCockpitService(deps: CockpitDeps) {
  const { root, index, queue } = deps;

  async function readIfPresent(path: string): Promise<Buffer | null> {
    return (await readVaultBytes(root, path))?.bytes ?? null;
  }

  async function file(path: string, fallback: () => string): Promise<CockpitFile> {
    const bytes = await readIfPresent(path).catch(() => null);

    return bytes
      ? { path, source: bytes.toString("utf8"), hash: sha256(bytes), exists: true }
      : { path, source: fallback(), hash: null, exists: false };
  }

  async function read(): Promise<CockpitFiles> {
    const guess = await guessedName(root, deps.author);
    const theme = await file(THEME_PATH, () => defaultThemeSource(guess));
    let names: string[] = [];

    try {
      await vaultEntry(root, DASHBOARD_DIR);
      names = (await readdir(join(root, DASHBOARD_DIR), { withFileTypes: true }))
        .flatMap((entry) =>
          entry.isFile() && entry.name.endsWith(".md") ? [`${DASHBOARD_DIR}/${entry.name}`] : [],
        )
        .filter(isCockpitPath)
        .toSorted();
    } catch {
      names = [];
    }

    const dashboards = await Promise.all(names.map((path) => file(path, () => "")));

    return {
      theme,
      dashboards:
        dashboards.length > 0
          ? dashboards
          : [
              {
                path: dashboardPath("home"),
                source: defaultHomeSource(),
                hash: null,
                exists: false,
              },
            ],
    };
  }

  async function attempt(
    label: string,
    job: (
      commit: (path: string, verb: string) => Promise<string | null>,
    ) => Promise<CockpitWriteResult>,
  ): Promise<CockpitOutcome> {
    try {
      if (queue.blocked) throw new Refused(423, "Sync conflict: resolve it before writing");

      try {
        await queue.pull();
      } catch (error) {
        console.error("Pull before cockpit write failed; continuing offline", error);
      }

      if (queue.blocked) throw new Refused(423, "Sync conflict: resolve it before writing");

      const result = await queue.runAtomic(label, (transaction) =>
        job((path, verb) => transaction.commitPaths([path], `app: ${verb} ${path}`)),
      );

      deps.changed?.();
      void queue.push().catch(() => {});

      return { ok: true, result };
    } catch (error) {
      if (error instanceof Refused)
        return { ok: false, status: error.status, message: error.message };

      if (error instanceof VaultPathError)
        return { ok: false, status: 422, message: error.message };

      throw error;
    }
  }

  function write(request: CockpitWriteRequest): Promise<CockpitOutcome> {
    if (!isCockpitPath(request.path)) {
      return Promise.resolve({ ok: false, status: 422, message: "Not a cockpit file" });
    }

    return attempt("cockpit write", async (queueCommit) => {
      const full = join(root, request.path);
      const current = await readIfPresent(request.path);
      const currentHash = current ? sha256(current) : null;

      if (currentHash !== request.baseHash) {
        throw new Refused(409, "The file changed since it was read");
      }

      const content = request.content.endsWith("\n") ? request.content : `${request.content}\n`;

      if (current && current.toString("utf8") === content) {
        return { commit: null, path: request.path, hash: currentHash };
      }

      await checkWriteTarget(root, request.path);
      await writeAtomic(full, content);
      let commit: string | null = null;

      try {
        commit = await queueCommit(request.path, current ? "customize" : "create");
      } catch (error) {
        if (current) await writeAtomic(full, current);
        else await rm(full, { force: true });

        throw error;
      }

      return { commit, path: request.path, hash: sha256(content) };
    });
  }

  function remove(request: CockpitRemoveRequest): Promise<CockpitOutcome> {
    if (!isCockpitPath(request.path) || request.path === THEME_PATH) {
      return Promise.resolve({ ok: false, status: 422, message: "Only dashboards can be removed" });
    }

    return attempt("cockpit remove", async (queueCommit) => {
      const full = join(root, request.path);
      const current = await readIfPresent(request.path);

      if (!current) throw new Refused(404, "Dashboard not found");

      if (sha256(current) !== request.baseHash) {
        throw new Refused(409, "The file changed since it was read");
      }

      await rm(full, { force: true });
      let commit: string | null = null;

      try {
        commit = await queueCommit(request.path, "remove");
      } catch (error) {
        await writeAtomic(full, current);

        throw error;
      }

      return { commit, path: request.path, hash: null };
    });
  }

  async function activity(days: number, includePrivate: boolean): Promise<ActivityDay[]> {
    const today = todayIn(deps.timezone);
    const first = addDays(today, -(days - 1));

    // With TZ set, git reads `--since` and prints `format-local` dates in the vault's time zone.
    const result = await git(
      root,
      [
        "--literal-pathspecs",
        "log",
        `--since=${first} 00:00:00`,
        "-z",
        "--name-only",
        "--no-renames",
        "--format=%x00%x01%ad",
        "--date=format-local:%Y-%m-%d",
      ],
      { env: { TZ: deps.timezone } },
    );

    const counts = new Map<string, number>();

    if (result.code === 0) {
      for (const entry of result.stdout.split("\0\x01").slice(1)) {
        const [date = "", ...rest] = entry.split("\0");
        const day = date.trim();
        const files = rest.map((path) => path.trim()).filter(Boolean);

        const visible =
          includePrivate || files.length === 0 || files.some((path) => !index.isPrivatePath(path));

        if (/^\d{4}-\d{2}-\d{2}$/.test(day) && visible) {
          counts.set(day, (counts.get(day) ?? 0) + 1);
        }
      }
    }

    return Array.from({ length: days }, (_, offset) => {
      const date = addDays(first, offset);

      return { date, count: counts.get(date) ?? 0 };
    });
  }

  return { read, write, remove, activity };
}
