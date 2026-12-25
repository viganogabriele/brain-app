import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { GitPullRequest } from "lucide-react";
import { useState } from "react";
import { z } from "zod";

import { usePrivateMode } from "../../lib/private-mode.tsx";
import { Disclosure } from "../ui/disclosure.tsx";
import { Input } from "../ui/input.tsx";

const FEED = z.object({
  login: z.string(),
  partial: z.boolean(),
  pulls: z.array(
    z.object({
      title: z.string(),
      number: z.number(),
      url: z.string().regex(/^https:\/\/github\.com\//),
      draft: z.boolean(),
    }),
  ),
});

const FRESH_MS = 120_000;

/** Your open pull requests on GitHub, across repositories. Asked for only while it is on screen. */
export function PullList({ filter = false, limit }: { filter?: boolean; limit?: number }) {
  const [text, setText] = useState("");

  const query = useQuery({
    queryKey: ["my-pulls"],
    queryFn: async () => {
      const response = await fetch("/api/github/mine?private=1");
      const data: unknown = await response.json();

      if (!response.ok) throw new Error(z.object({ message: z.string() }).parse(data).message);

      return FEED.parse(data);
    },
    refetchInterval: FRESH_MS,
    staleTime: FRESH_MS,
    retry: false,
  });

  const pulls = query.data?.pulls.filter((pull) =>
    `${pull.title} ${pull.url} #${pull.number}`.toLowerCase().includes(text.trim().toLowerCase()),
  );

  const shown = pulls?.slice(0, limit);
  const more = (pulls?.length ?? 0) - (shown?.length ?? 0);

  if (query.isPending) return <p className="text-sm text-muted-foreground">Checking GitHub…</p>;

  if (query.error)
    return (
      <p role="alert" className="text-sm text-muted-foreground">
        {query.error.message}
      </p>
    );

  return (
    <div className="space-y-2">
      {filter && query.data.pulls.length > 8 && (
        <Input
          type="search"
          aria-label="Filter pull requests"
          placeholder="Find by repository, title or number…"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      <ul>
        {shown?.map((pull) => (
          <li key={pull.url}>
            <a className="list-row" href={pull.url} target="_blank" rel="noreferrer">
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-medium">{pull.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {pull.url.split("/").slice(3, 5).join("/")} #{pull.number}
                  {pull.draft && " · Draft"}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
      {more > 0 && (
        <Link to="/issues" className="text-xs text-muted-foreground hover:text-foreground">
          {more} more
        </Link>
      )}
      {pulls?.length === 0 && (
        <p className="text-sm text-muted-foreground">No open pull requests.</p>
      )}
      {query.data.partial && (
        <p className="text-xs text-muted-foreground">GitHub returned only part of the list.</p>
      )}
    </div>
  );
}

/** The same list folded under a heading. It can name private repositories, so it follows that switch. */
export function MyPulls() {
  const { isPrivate } = usePrivateMode();
  const [open, setOpen] = useState(false);

  if (!isPrivate) return null;

  return (
    <section aria-label="Open pull requests" className="surface-panel p-2">
      <Disclosure
        open={open}
        onOpenChange={setOpen}
        title={
          <>
            <GitPullRequest aria-hidden="true" className="size-4" />
            My open pull requests
          </>
        }
      >
        <div className="px-2 pb-2">{open && <PullList filter />}</div>
      </Disclosure>
    </section>
  );
}
