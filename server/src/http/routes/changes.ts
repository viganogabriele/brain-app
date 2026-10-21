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
  const visible: Commit[] = [];
  const pageSize = Math.max(limit, 100);

  // A request has a fixed work budget even when almost all history is private.
  for (let skip = 0; skip < 10_000; skip += pageSize) {
    const commits = await deps.readLog(deps.config.vaultPath, { path, limit: pageSize, skip });

    for (const commit of commits) {
      const entry = includePrivate ? commit : visibleCommit(commit, deps);

      if (entry) visible.push(entry);

      if (visible.length === limit) return visible;
    }

    if (commits.length < pageSize) break;
  }

  return visible;
}
