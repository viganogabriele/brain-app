import { openAppDatabase } from "./database.ts";
import { z } from "zod";

interface Preferences {
  getPreference<S extends z.ZodType>(key: string, schema: S): z.infer<S> | null;
  setPreference<S extends z.ZodType>(key: string, schema: S, value: z.infer<S>): void;
  close(): void;
}

export function openPreferences(path: string): Preferences {
  const db = openAppDatabase(path);

  return {
    getPreference(key, schema) {
      const row = z
        .object({ value: z.string() })
        .nullish()
        .parse(db.prepare("SELECT value FROM preferences WHERE key = ?").get(key));

      return row ? schema.parse(JSON.parse(row.value)) : null;
    },
    setPreference(key, schema, value) {
      db.prepare(
        `INSERT INTO preferences (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ).run(key, JSON.stringify(schema.parse(value)));
    },
    close() {
      db.close();
    },
  };
}
