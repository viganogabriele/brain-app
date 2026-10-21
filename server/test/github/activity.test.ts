import { expect, it } from "vite-plus/test";
import { githubRepository } from "@brain/shared";
import { githubActivity } from "../../src/github/activity.ts";

it("uses an explicit repository or a unique file reference, and never guesses from a project title", () => {
  expect(
    githubRepository({
      fields: { github: "owner/brain-app" },
      body: "https://github.com/other/dependency",
    }),
  ).toEqual({ owner: "owner", name: "brain-app", url: "https://github.com/owner/brain-app" });
  expect(githubRepository({ fields: {}, body: "Project title only" })).toBeNull();
  expect(
    githubRepository({ fields: {}, body: "https://github.com/a/one and https://github.com/b/two" }),
  ).toBeNull();
  expect(
    githubRepository({ fields: { repository: "https://github.com.evil.test/a/b" }, body: "" }),
  ).toBeNull();
  expect(
    githubRepository({ fields: { repository: "git@github.com:owner/repo.git" }, body: "" })?.url,
  ).toBe("https://github.com/owner/repo");
});

it("reads actual open PR and issue searches separately without forwarding credentials to the client", async () => {
  const repo = { owner: "owner", name: "brain-app", url: "https://github.com/owner/brain-app" };
  const seen: string[] = [];

  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : input instanceof URL ? input.href : input,
    );

    seen.push(url.searchParams.get("q") ?? "");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-credential");
    const pull = url.searchParams.get("q")?.includes("is:pr");

    return Response.json({
      total_count: pull ? 9 : 2,
      items: [
        {
          number: pull ? 7 : 3,
          title: pull ? "Polish task lists" : "Fix layout",
          html_url: `${repo.url}/${pull ? "pull" : "issues"}/${pull ? 7 : 3}`,
          draft: pull,
        },
      ],
    });
  };

  const activity = await githubActivity(repo, fetcher, "test-credential");
  expect(seen).toEqual([
    "repo:owner/brain-app is:open is:pr",
    "repo:owner/brain-app is:open is:issue",
  ]);
  expect(activity).toMatchObject({
    pullCount: 9,
    issueCount: 2,
    pulls: [{ number: 7, draft: true }],
    issues: [{ number: 3, draft: false }],
  });
  expect(JSON.stringify(activity)).not.toContain("test-credential");
  await expect(
    githubActivity(repo, async () => new Response("", { status: 403 }), null),
  ).rejects.toThrow("rate limit");
});
