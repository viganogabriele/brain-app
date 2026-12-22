import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { GithubActivitySchema, GithubUrlSchema, type GithubRepository } from "@brain/shared";

const exec = promisify(execFile);
const MAX_RESPONSE = 16 * 1024 * 1024;

const SearchResult = z.object({
  total_count: z.number(),
  items: z.array(
    z.object({
      number: z.number(),
      title: z.string(),
      html_url: GithubUrlSchema,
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

async function readJson(response: Response) {
  const chunks: Uint8Array[] = [];
  let size = 0;

  for await (const chunk of response.body ?? []) {
    size += chunk.length;

    if (size > MAX_RESPONSE) throw new GithubActivityError("GitHub sent too much data.");
    chunks.push(chunk);
  }

  return z.json().parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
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
      redirect: "error",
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

    return SearchResult.parse(await readJson(response));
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

export async function myPulls(credential?: string | null, fetcher: typeof fetch = fetch) {
  const auth = credential ?? (await token());

  if (!auth)
    throw new GithubActivityError("Connect GitHub using GH_TOKEN or gh auth login on the server.");
  const headers = { Authorization: "Bearer " + auth, "User-Agent": "Brain-app" };
  const signal = AbortSignal.timeout(20000);

  async function get(path: string) {
    const response = await fetcher("https://api.github.com/" + path, {
      headers,
      redirect: "error",
      signal,
    });

    if (!response.ok)
      throw new GithubActivityError("GitHub unavailable. Check token permissions and rate limits.");

    return readJson(response);
  }

  const { login } = z.object({ login: z.string().regex(/^[\w-]+$/) }).parse(await get("user"));
  const pulls = new Map<string, ReturnType<typeof entries>[number]>();

  for (let page = 1; page <= 10; page++) {
    const params = new URLSearchParams({
      q: "author:" + login + " is:pr is:open",
      sort: "updated",
      order: "desc",
      per_page: "100",
      page: String(page),
    });

    const result = SearchResult.extend({ incomplete_results: z.boolean().optional() }).parse(
      await get("search/issues?" + params),
    );

    if (result.incomplete_results)
      throw new GithubActivityError("GitHub search incomplete. Please retry.");

    for (const entry of entries(result)) pulls.set(entry.url, entry);

    if (pulls.size >= result.total_count)
      return { login, pulls: [...pulls.values()], partial: false };

    if (result.items.length < 100) break;
  }

  return { login, pulls: [...pulls.values()], partial: true };
}
