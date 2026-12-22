import { z } from "zod";

import { openAppDatabase } from "../database.ts";
import type { PathStore } from "./vault-index.ts";

const HAD_RULES = "privateRules";

export function openPrivatePaths(path: string): PathStore & { close(): void } {
  const db = openAppDatabase(path);

  return {
    load: () =>
      z
        .array(z.object({ path: z.string() }))
        .parse(db.prepare("SELECT path FROM private_paths").all())
        .map((row) => row.path),
    hadRules() {
      const row = z
        .object({ value: z.enum(["true", "false"]) })
        .optional()
        .parse(db.prepare("SELECT value FROM preferences WHERE key = ?").get(HAD_RULES));

      return row ? row.value === "true" : null;
    },
    save(paths, hasRules) {
      const insert = db.prepare("INSERT INTO private_paths (path) VALUES (?)");

      db.transaction(() => {
        db.prepare("DELETE FROM private_paths").run();

        for (const entry of paths) insert.run(entry);
        db.prepare("INSERT OR REPLACE INTO preferences (key, value) VALUES (?, ?)").run(
          HAD_RULES,
          String(hasRules),
        );
      })();
    },
    close: () => db.close(),
  };
}
