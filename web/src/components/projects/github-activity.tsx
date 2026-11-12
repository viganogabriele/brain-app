import { useState, type FormEvent } from "react";
import { useSetFields } from "../../lib/ops.ts";
import { Input } from "../ui/input.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { GithubActivitySchema, githubRepository, type ItemDetail } from "@brain/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, GitPullRequest, CircleDot, RefreshCw } from "lucide-react";
import { useApiClient } from "../../lib/queries.ts";
import { usePrivateMode } from "../../lib/private-mode.tsx";
import { Button } from "../ui/button.tsx";
import { ReadState } from "../collection/read-state.tsx";

export function LinkRepositoryDialog({
  item,
  open,
  onOpenChange,
}: {
  item: ItemDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [baseHash, setBaseHash] = useState(item.hash);
  const write = useSetFields();

  function submit(event: FormEvent) {
    event.preventDefault();
    const repository = githubRepository({ fields: { github: url.trim() }, body: "" });

    if (!repository) {
      setError("Enter a GitHub repository URL.");

      return;
    }

    write.mutate(
      { path: item.path, baseHash, fields: { github: repository.url } },
      { onSuccess: () => onOpenChange(false) },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);

        if (next) {
          setBaseHash(item.hash);
          setUrl("");
          setError("");
          write.reset();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link a GitHub repository</DialogTitle>
          <DialogDescription>
            The URL is saved in this file’s <code>github</code> field. Open pull requests and issues
            then appear on this page.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <Input
            autoFocus
            aria-label="Repository URL"
            placeholder="https://github.com/owner/repository"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
          {(error || write.error) && (
            <p role="alert" className="text-sm text-destructive">
              {error || write.error?.message}
            </p>
          )}
          <DialogFooter>
            <Button asChild variant="ghost">
              <a
                href={`https://github.com/search?type=repositories&q=${encodeURIComponent(item.title)}`}
                target="_blank"
                rel="noreferrer"
              >
                Search GitHub
                <ArrowUpRight aria-hidden="true" />
              </a>
            </Button>
            <Button type="submit" disabled={write.isPending || !url.trim()}>
              {write.isPending ? "Saving…" : "Save repository"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function GithubActivity({ item }: { item: ItemDetail }) {
  const repository = githubRepository(item);
  const api = useApiClient();
  const { isPrivate } = usePrivateMode();

  const query = useQuery({
    queryKey: ["github-activity", item.path, item.hash, isPrivate],
    enabled: Boolean(repository),
    queryFn: () => api.get("github/activity", GithubActivitySchema, { path: item.path }),
    staleTime: 60_000,
    retry: false,
  });

  if (!repository) return null;

  return (
    <section className="surface-panel space-y-4 p-6" aria-label="GitHub activity">
      <div className="section-heading">
        <a
          href={repository.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 min-w-0 items-center gap-2 break-all font-medium hover:text-primary"
        >
          {repository.owner}/{repository.name}
          <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
        </a>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Refresh GitHub activity"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw aria-hidden="true" />
        </Button>
      </div>
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && (
        <div className="github-columns">
          {[
            {
              name: "Pull requests",
              kind: "pulls",
              count: query.data.pullCount,
              entries: query.data.pulls,
              Icon: GitPullRequest,
            },
            {
              name: "Issues",
              kind: "issues",
              count: query.data.issueCount,
              entries: query.data.issues,
              Icon: CircleDot,
            },
          ].map(({ name, kind, count, entries, Icon }) => (
            <div key={kind} className="min-w-0 space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <Icon className="size-4" aria-hidden="true" />
                {name}
                <span className="text-muted-foreground">{count} open</span>
              </h3>
              <ul className="space-y-1">
                {entries.map((entry) => (
                  <li key={entry.number}>
                    <a className="github-entry" href={entry.url} target="_blank" rel="noreferrer">
                      <span className="shrink-0 text-xs text-muted-foreground">
                        #{entry.number}
                      </span>
                      <span className="min-w-0 break-words">
                        {entry.title}
                        {entry.draft && (
                          <span className="ml-2 text-xs text-muted-foreground">Draft</span>
                        )}
                      </span>
                      <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
              {count === 0 && <p className="text-sm text-muted-foreground">None open</p>}
              {count > entries.length && (
                <a
                  className="inline-flex min-h-11 items-center text-sm text-primary hover:underline"
                  href={`${repository.url}/${kind}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View all {name.toLowerCase()}
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
