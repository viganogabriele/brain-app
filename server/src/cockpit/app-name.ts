import { appNameOf, defaultThemeSource, parseTheme, THEME_PATH } from "@brain/shared";

import { git } from "../git/run.ts";
import { readVaultBytes } from "../vault/safe-path.ts";

/**
 * What `name` starts as before `.brain/theme.md` exists: the first name of whoever the vault's commits are
 * made as, which is `GIT_AUTHOR_NAME` when it is set and the git configuration otherwise.
 */
export async function guessedName(root: string, author: string | null): Promise<string> {
  const configured = author ? null : await git(root, ["config", "user.name"]).catch(() => null);

  const name = author ?? (configured?.code === 0 ? configured.stdout : "");

  return name.trim().split(/\s+/)[0] ?? "";
}

/** The name the app goes by (`name` in `.brain/theme.md`), read afresh so an edit shows on the next page. */
export async function readAppName(root: string, author: string | null): Promise<string> {
  const file = await readVaultBytes(root, THEME_PATH).catch(() => null);

  const source =
    file?.bytes.toString("utf8") ?? defaultThemeSource(await guessedName(root, author));

  return appNameOf(parseTheme(source).theme);
}
