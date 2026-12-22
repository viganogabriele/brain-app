import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { CompiledRules } from "../vault/globs.ts";
import { readVaultFile } from "../vault/read-file.ts";
import { VaultFileTooLarge } from "../vault/safe-path.ts";
import { scanVault } from "../vault/scan.ts";
import type { VaultFile } from "../vault/types.ts";
import { problem } from "./problems.ts";
import type { Problem } from "@brain/shared";

export async function readIndexFile(
  root: string,
  path: string,
  rules: CompiledRules,
  errors: Map<string, Problem>,
): Promise<VaultFile | null> {
  errors.delete(path);

  try {
    return await readVaultFile(root, path, rules);
  } catch (error) {
    const message =
      error instanceof VaultFileTooLarge ? `${error.message}: skipped` : "Could not read file";

    errors.set(path, problem("frontmatter", path, message));

    return null;
  }
}

export async function scanIndexFiles(
  root: string,
  rules: CompiledRules,
  errors: Map<string, Problem>,
): Promise<Map<string, VaultFile>> {
  errors.clear();

  try {
    const scan = await scanVault(root, rules);

    return new Map([...scan.items, ...scan.templates].map((file) => [file.path, file]));
  } catch {
    const files = new Map<string, VaultFile>();

    async function walk(directory: string): Promise<void> {
      try {
        for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
          const path = directory ? `${directory}/${entry.name}` : entry.name;

          if (entry.name.startsWith(".") || entry.name === "node_modules" || rules.isIgnored(path))
            continue;

          if (entry.isDirectory()) await walk(path);
          else if (entry.isFile()) {
            const file = await readIndexFile(root, path, rules, errors);

            if (file) files.set(path, file);
          }
        }
      } catch {
        errors.set(directory, problem("frontmatter", directory, "Could not read directory"));
      }
    }

    await walk("");

    return files;
  }
}
