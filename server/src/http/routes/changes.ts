import type { Commit } from "@brain/shared";
import type { AppDeps } from "../app.ts";

function visibleCommit(commit: Commit, deps: AppDeps): Commit | null {
  const hidden = commit.files.filter((path) => deps.index.isPrivatePath(path));
  const files = commit.files.filter((path) => !deps.index.isPrivatePath(path));

  if (hidden.length && !files.length) return null;
  let subject = commit.subject;

  for (const path of hidden.toSorted((a, b) => b.length - a.length)) {
    subject = subject.replaceAll(path, "a private file");
  }

  return { ...commit, files, subject };
}

export async function changes(
  deps: AppDeps,
  includePrivate: boolean,
  limit: number,
  path?: string,
): Promise<Commit[]> {
  if (!includePrivate && path !== undefined && deps.index.isPrivatePath(path)) return [];
  let count = limit;

  while (true) {
    const commits = await deps.readLog(deps.config.vaultPath, { path, limit: count });

    const visible = includePrivate
      ? commits
      : commits.flatMap((commit) => {
          const entry = visibleCommit(commit, deps);

          return entry ? [entry] : [];
        });

    if (visible.length >= limit || commits.length < count) return visible.slice(0, limit);
    count *= 2;
  }
}
