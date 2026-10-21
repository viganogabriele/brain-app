import type { Commit, Origin } from "@brain/shared";
import { git } from "./run.ts";

export function originOf(subject: string): Origin {
  for (const origin of ["app", "agent", "sync", "external"] as const) {
    if (subject.startsWith(`${origin}:`)) return origin;
  }

  return "other";
}

export async function readLog(
  root: string,
  options: { path?: string; limit: number; skip?: number },
): Promise<Commit[]> {
  if (!Number.isInteger(options.limit) || options.limit < 1) return [];

  if (options.skip !== undefined && (!Number.isInteger(options.skip) || options.skip < 0))
    return [];

  const args = [
    "--literal-pathspecs",
    "log",
    `--max-count=${options.limit}`,
    `--skip=${options.skip ?? 0}`,
    "-z",
    "--root",
    "-m",
    "--no-renames",
    "--full-diff",
    "--name-only",
    "--format=%x00%H%x00%h%x00%aI%x00%s",
  ];

  if (options.path !== undefined) args.push("--", options.path);
  const result = await git(root, args);

  if (result.code !== 0) {
    if (/not a git repository|does not have any commits|bad default revision/i.test(result.stderr))
      return [];
    throw new Error(result.stderr.trim() || "Could not read git history");
  }

  const fields = result.stdout.split("\0");
  const commits = new Map<string, Commit>();
  let current: Commit | undefined;
  let firstFile = false;

  for (let at = 0; at < fields.length;) {
    const field = fields[at++];

    if (field === "" && /^[a-f0-9]{40,64}$/.test(fields[at] ?? "")) {
      const hash = fields[at++] ?? "";
      const shortHash = fields[at++] ?? "";
      const date = fields[at++] ?? "";
      const subject = fields[at++] ?? "";
      const origin = originOf(subject);
      current = commits.get(hash) ?? {
        hash,
        shortHash,
        date,
        subject,
        origin,
        files: [],
        undoable: origin === "app" || origin === "agent",
      };
      commits.set(hash, current);
      firstFile = true;
    } else if (field && current) {
      const path = firstFile && field.startsWith("\n") ? field.slice(1) : field;
      firstFile = false;

      if (path && !current.files.includes(path)) current.files.push(path);
    }
  }

  return [...commits.values()];
}
