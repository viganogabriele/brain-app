import { z } from "zod";
import type { ItemDetail, FieldValue } from "./vault.ts";

/** Shown as a link: another host or scheme (`javascript:`) is refused. */
export const GithubUrlSchema = z.url().regex(/^https:\/\/github\.com\//);

export const GithubRepositorySchema = z.object({
  owner: z.string(),
  name: z.string(),
  url: GithubUrlSchema,
});

export type GithubRepository = z.infer<typeof GithubRepositorySchema>;

export const GithubEntrySchema = z.object({
  number: z.number(),
  title: z.string(),
  url: GithubUrlSchema,
  draft: z.boolean(),
});

export const GithubActivitySchema = z.object({
  repository: GithubRepositorySchema,
  pulls: z.array(GithubEntrySchema),
  issues: z.array(GithubEntrySchema),
  pullCount: z.number(),
  issueCount: z.number(),
  updatedAt: z.string(),
});

function text(value: FieldValue | undefined): string {
  const result = z.string().safeParse(value);

  return result.success ? result.data : "";
}

function parseRepository(input: string): GithubRepository | null {
  const match =
    /^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:)([\w-]+)\/([\w.-]+)(?:[/?#]|$)/i.exec(
      input,
    );

  const owner = match?.[1];
  const name = match?.[2]?.replace(/\.git$/, "");

  if (
    !owner ||
    !name ||
    [".", ".."].includes(name) ||
    ["settings", "search", "topics", "orgs", "users", "features"].includes(owner.toLowerCase())
  )
    return null;

  return { owner, name, url: `https://github.com/${owner}/${name}` };
}

/** Prefer an explicit repository field. Infer from the body only when it contains one unique repository. */
export function githubRepository(
  item: Pick<ItemDetail, "fields" | "body">,
): GithubRepository | null {
  for (const [key, value] of Object.entries(item.fields)) {
    if (!/^(?:github|github_url|repository|repo|repository_url|source_code)$/i.test(key)) continue;
    const valueText = text(value).trim();

    const repo = parseRepository(
      valueText.includes(":") ? valueText : `https://github.com/${valueText}`,
    );

    if (repo) return repo;
  }

  const candidates =
    [...Object.values(item.fields).map(text), item.body]
      .join("\n")
      .match(/https?:\/\/(?:www\.)?github\.com\/[\w.-]+\/[\w.-]+(?:\.git)?/g) ?? [];

  const repos = new Map<string, GithubRepository>();

  for (const candidate of candidates) {
    const repo = parseRepository(candidate);

    if (repo) repos.set(`${repo.owner}/${repo.name}`.toLowerCase(), repo);
  }

  return repos.size === 1 ? ([...repos.values()][0] ?? null) : null;
}
