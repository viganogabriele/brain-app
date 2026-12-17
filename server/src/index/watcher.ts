import { ISSUE_DIR, isIssuePath } from "@brain/shared";
import { relative, resolve } from "node:path";
import { watch } from "chokidar";
import { compileRules } from "../vault/globs.ts";
import { isCandidatePath } from "../vault/read-file.ts";
import type { VaultIndex } from "./vault-index.ts";

const isCockpitLocal = (local: string) =>
  local === ".brain/theme.md" ||
  local === ".brain/dashboards" ||
  /^\.brain\/dashboards\/[^/]+\.md$/.test(local);

const isIssueLocal = (local: string) =>
  local === ISSUE_DIR || /^\.brain\/issues\/[^/.][^/]*$/.test(local) || isIssuePath(local);

export function watchVault(
  index: VaultIndex,
  options: { debounceMs?: number; onCockpit?: () => void; onIssues?: () => void } = {},
) {
  let cockpitTimer: ReturnType<typeof setTimeout> | undefined;
  let issuesTimer: ReturnType<typeof setTimeout> | undefined;
  const paths = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = Promise.resolve();

  const watcher = watch(index.root, {
    ignoreInitial: true,
    followSymlinks: false,
    atomic: true,
    awaitWriteFinish: { stabilityThreshold: 60, pollInterval: 10 },
    ignored: (path, stats) => {
      const local = relative(index.root, path).split("\\").join("/");

      if (!local) return false;

      if (
        local
          .split("/")
          .some(
            (segment) =>
              segment === "node_modules" || (segment.startsWith(".") && segment !== ".brain"),
          )
      )
        return true;

      if (
        local === ".brain" ||
        local === ".brain/schema.json" ||
        isCockpitLocal(local) ||
        isIssueLocal(local)
      )
        return false;

      if (compileRules(index.model.rules).isIgnored(local)) return true;

      return stats?.isFile() === true && !isCandidatePath(local, compileRules(index.model.rules));
    },
  });

  let fallback: ReturnType<typeof setInterval> | undefined;
  watcher.on("error", (error) => {
    console.error("Vault watcher failed; using periodic reload", error);
    fallback ??= setInterval(() => {
      pending = pending
        .then(() => index.reload())
        .then(() => {})
        .catch((cause) => {
          console.error("Vault watcher fallback failed", cause);
        });
    }, 30_000);
    fallback.unref();
  });

  watcher.on("all", (event, path) => {
    if (!["add", "change", "unlink"].includes(event)) return;
    const local = relative(index.root, resolve(path)).split("\\").join("/");

    if (isCockpitLocal(local)) {
      clearTimeout(cockpitTimer);
      cockpitTimer = setTimeout(() => options.onCockpit?.(), options.debounceMs ?? 75);

      return;
    }

    if (isIssuePath(local)) {
      clearTimeout(issuesTimer);
      issuesTimer = setTimeout(() => options.onIssues?.(), options.debounceMs ?? 75);

      return;
    }

    if (local !== ".brain/schema.json" && !isCandidatePath(local, compileRules(index.model.rules)))
      return;
    paths.add(local);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const batch = [...paths];
      paths.clear();
      pending = pending
        .then(async () => {
          await index.reload(batch);
        })
        .catch((error) => {
          console.error("Vault watcher reload failed", error);
        });
    }, options.debounceMs ?? 75);
  });

  return {
    async close() {
      clearTimeout(timer);
      clearTimeout(cockpitTimer);
      clearTimeout(issuesTimer);
      clearInterval(fallback);
      await watcher.close();
      await pending;
    },
  };
}
