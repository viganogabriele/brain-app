import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { readVaultFile } from "./read-file.ts";

import type { CompiledRules } from "./globs.ts";
import type { ScanResult } from "./types.ts";

export async function scanVault(root: string, rules: CompiledRules): Promise<ScanResult> {
  const result: ScanResult = { items: [], templates: [] };

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(join(root, directory), { withFileTypes: true });

    for (const entry of entries) {
      const path = directory === "" ? entry.name : `${directory}/${entry.name}`;

      if (entry.name.startsWith(".") || entry.name === "node_modules" || rules.isIgnored(path)) {
        continue;
      }

      if (entry.isDirectory()) {
        await walk(path);
      } else if (entry.isFile()) {
        const file = await readVaultFile(root, path, rules);

        if (file) {
          (file.isTemplate ? result.templates : result.items).push(file);
        }
      }
    }
  }

  await walk("");
  result.items.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  result.templates.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  return result;
}
