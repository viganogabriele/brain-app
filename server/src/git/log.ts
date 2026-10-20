import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Commit, Origin } from "@brain/shared";

const run = promisify(execFile);

export function originOf(subject: string): Origin {
  for (const origin of ["app", "agent", "sync", "external"] as const) {
    if (subject.startsWith(`${origin}:`)) return origin;
  }

  return "other";
}

export async function readLog(
  root: string,
  options: { path?: string; limit: number },
): Promise<Commit[]> {
  if (!Number.isInteger(options.limit) || options.limit < 1) return [];

  const git = async (args: string[]) =>
    (
      await run("git", ["--literal-pathspecs", "-C", root, ...args], {
        maxBuffer: 32 * 1024 * 1024,
      })
    ).stdout;

  try {
    await git(["rev-parse", "--git-dir"]);
    await git(["rev-parse", "--verify", "HEAD"]);
  } catch {
    return [];
  }

  const args = ["log", `--max-count=${options.limit}`, "-z", "--format=%H%x00%h%x00%aI%x00%s"];

  if (options.path !== undefined) args.push("--", options.path);
  const fields = (await git(args)).split("\0");
  const commits: Commit[] = [];

  for (let offset = 0; offset + 3 < fields.length; offset += 4) {
    const hash = fields[offset];
    const shortHash = fields[offset + 1];
    const date = fields[offset + 2];
    const subject = fields[offset + 3];

    if (!hash || !shortHash || !date || subject === undefined) continue;

    const files = (
      await git(["diff-tree", "--root", "-m", "--no-commit-id", "--name-only", "-r", "-z", hash])
    )
      .split("\0")
      .filter(Boolean);

    const origin = originOf(subject);
    commits.push({
      hash,
      shortHash,
      date,
      subject,
      origin,
      files: [...new Set(files)],
      undoable: origin === "app" || origin === "agent",
    });
  }

  return commits;
}
