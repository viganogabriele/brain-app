import { relative, resolve } from "node:path";
import { watch } from "chokidar";
import { compileRules } from "../vault/globs.ts";
import { isCandidatePath } from "../vault/read-file.ts";
import type { VaultIndex } from "./vault-index.ts";

export function watchVault(index: VaultIndex, options: { debounceMs?: number } = {}) {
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

      if (local === ".brain" || local === ".brain/schema.json") return false;

      if (compileRules(index.model.rules).isIgnored(local)) return true;

      return stats?.isFile() === true && !isCandidatePath(local, compileRules(index.model.rules));
    },
  });

  watcher.on("all", (event, path) => {
    if (!["add", "change", "unlink"].includes(event)) return;
    const local = relative(index.root, resolve(path)).split("\\").join("/");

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
      await watcher.close();
      await pending;
    },
  };
}
