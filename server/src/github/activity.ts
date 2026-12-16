import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { GithubActivitySchema, type GithubRepository } from "@brain/shared";

const exec = promisify(execFile);

const SearchResult = z.object({
  total_count: z.number(),
  items: z.array(
    z.object({
      number: z.number(),
      title: z.string(),
      html_url: z.url(),
      draft: z.boolean().optional(),
    }),
  ),
});

export class GithubActivityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubActivityError";
  }
}

let cachedToken: Promise<string | null> | undefined;

async function token() {
  cachedToken ??= exec("gh", ["auth", "token", "--hostname", "github.com"], {
    timeout: 5000,
    maxBuffer: 8192,
  })
    .then((result) => result.stdout.trim() || null)
    .catch(() => null);

  return cachedToken;
}

const entries = (result: z.infer<typeof SearchResult>) =>
  result.items.map((entry) => ({
    number: entry.number,
    title: entry.title,
    url: entry.html_url,
    draft: entry.draft ?? false,
  }));

export async function githubActivity(
  repository: GithubRepository,
  fetcher: typeof fetch = fetch,
  credential?: string | null,
) {
  const auth = credential === undefined ? await token() : credential;
  const headers = new Headers({ Accept: "application/vnd.github+json", "User-Agent": "Brain-app" });

  if (auth) headers.set("Authorization", `Bearer ${auth}`);

  async function search(kind: "pr" | "issue") {
    const query = new URLSearchParams({
      q: `repo:${repository.owner}/${repository.name} is:open is:${kind}`,
      per_page: "6",
      sort: "updated",
      order: "desc",
    });

    const response = await fetcher(`https://api.github.com/search/issues?${query.toString()}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok)
      throw new GithubActivityError(
        response.status === 401 || response.status === 404 || response.status === 422
          ? "Repository unavailable. Check its URL and GitHub access."
          : response.status === 403 || response.status === 429
            ? "GitHub rate limit reached. Try again later."
            : "Could not load GitHub activity.",
      );

    return SearchResult.parse(await response.json());
  }

  const [pulls, issues] = await Promise.all([search("pr"), search("issue")]);

  return GithubActivitySchema.parse({
    repository,
    pulls: entries(pulls),
    issues: entries(issues),
    pullCount: pulls.total_count,
    issueCount: issues.total_count,
    updatedAt: new Date().toISOString(),
  });
}
