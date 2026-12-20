import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { GitPullRequest, Users, Copy } from "lucide-react";
import { toast } from "sonner";
import { usePrivateMode } from "../../lib/private-mode.tsx";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";

const tasks = z.array(
  z.object({
    id: z.string(),
    project: z.string(),
    person: z.string(),
    title: z.string(),
    status: z.string(),
    note: z.string(),
    updated: z.number(),
    expires: z.number().nullable(),
  }),
);

const feed = z.object({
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

const panel = "min-w-0 rounded-2xl border bg-card p-5 space-y-4";
const heading = "flex items-center gap-2 font-semibold";

function Pulls() {
  const q = useQuery({
    queryKey: ["my-pulls"],
    queryFn: async () => {
      const r = await fetch("/api/github/mine?private=1");
      const data: unknown = await r.json();

      if (!r.ok) throw new Error(z.object({ message: z.string() }).parse(data).message);

      return feed.parse(data);
    },
    refetchInterval: 120000,
    retry: false,
  });

  const [filter, setFilter] = useState("");

  const rows = q.data?.pulls.filter((p) =>
    (p.title + " " + p.url + " #" + p.number).toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <section className={panel}>
      <h2 className={heading}>
        <GitPullRequest size={18} /> Open pull requests · {q.data?.pulls.length ?? "…"}
        <Button size="sm" variant="ghost" disabled={q.isFetching} onClick={() => void q.refetch()}>
          Refresh
        </Button>
      </h2>
      {q.isPending && <p>Checking GitHub…</p>}
      {q.error && <p role="alert">{q.error.message}</p>}
      {q.data && (
        <>
          <p className="text-sm text-muted-foreground">
            @{q.data.login} · Across accessible repositories{" "}
            {q.data.partial && "· Partial GitHub results"}
          </p>
          <Input
            aria-label="Filter pull requests"
            placeholder="Filter by repository, title or number"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="max-h-80 divide-y overflow-auto">
            {rows?.map((p) => (
              <a
                key={p.url}
                className="block rounded-lg px-2 py-3 hover:bg-muted"
                href={p.url}
                target="_blank"
                rel="noreferrer"
              >
                <span className="block text-xs text-muted-foreground">
                  {p.url.split("/").slice(3, 5).join("/")} #{p.number} {p.draft && "· Draft"}
                </span>
                <span className="break-words text-sm font-medium">{p.title}</span>
              </a>
            ))}
            {!rows?.length && <p>No open pull requests match.</p>}
          </div>
        </>
      )}
    </section>
  );
}

function Shared({ project }: { project?: string }) {
  const client = useQueryClient();
  const [link, setLink] = useState("");
  const queryKey = ["shared-assignments"];
  const url = "/api/assignments?private=1";

  const q = useQuery({
    queryKey,
    queryFn: async () => tasks.parse(await (await fetch(url)).json()),
    refetchInterval: 15000,
  });

  const save = useMutation({
    mutationFn: async (body: Record<string, string>) => {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!r.ok) throw new Error("Could not save assignment");

      return z.object({ key: z.string().optional() }).parse(await r.json());
    },
    onSuccess: ({ key }) => {
      setLink(key ? location.origin + "/share#" + key : "");
      void client.invalidateQueries({ queryKey });
    },
    onError: () => toast.error("Could not save assignment"),
  });

  const rows = q.data?.filter((t) => !project || t.project === project);

  return (
    <section className={panel}>
      <h2 className={heading}>
        <Users size={18} /> Shared tasks · {rows?.length ?? "…"}
      </h2>
      {project && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            save.mutate(
              {
                action: "create",
                project,
                person: z.string().parse(data.get("person")),
                title: z.string().parse(data.get("title")),
              },
              { onSuccess: () => form.reset() },
            );
          }}
        >
          <Input
            required
            maxLength={80}
            aria-label="Assignee"
            name="person"
            placeholder="Assignee (visible only to you)"
          />
          <Input
            required
            maxLength={500}
            aria-label="Shared task"
            name="title"
            placeholder="Describe the task for your guest"
          />
          <p className="text-xs text-muted-foreground">
            Anyone with the link can see this description and edit the status and update for 30
            days. Send it privately.
          </p>
          <Button disabled={save.isPending}>Create private link</Button>
        </form>
      )}
      {link && (
        <div className="space-y-2 rounded-xl bg-muted p-3">
          <Input aria-label="Guest link" readOnly value={link} onFocus={(e) => e.target.select()} />
          <Button
            size="sm"
            onClick={() =>
              void navigator.clipboard.writeText(link).then(
                () => toast.success("Link copied"),
                () => toast.error("Select and copy the link manually"),
              )
            }
          >
            <Copy />
            Copy link
          </Button>{" "}
          <Button variant="ghost" size="sm" onClick={() => setLink("")}>
            Hide
          </Button>
        </div>
      )}
      {q.error && <p role="alert">Could not load tasks.</p>}
      {rows?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {project ? "No shared tasks yet." : "Open a project to share a task."}
        </p>
      )}
      <div className="max-h-96 divide-y overflow-auto">
        {rows?.map((t) => (
          <article key={t.id} className="space-y-2 py-3 text-sm wrap-anywhere">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>{t.person}</strong>
              <span className="rounded-full bg-primary/10 px-2 text-primary">{t.status}</span>
            </div>
            {!project && <small>{t.project}</small>}
            <p>{t.title}</p>
            {t.note && (
              <blockquote className="whitespace-pre-wrap border-l-2 pl-3">{t.note}</blockquote>
            )}
            <p className="text-xs text-muted-foreground">
              Updated {new Date(t.updated).toLocaleString()} ·{" "}
              {t.expires === null
                ? "Revoked"
                : t.expires < Date.now()
                  ? "Expired"
                  : "Expires " + new Date(t.expires).toLocaleDateString()}
            </p>
            {project && (
              <div className="flex flex-wrap">
                {(["renew", "revoke", "delete"] as const).map((action) => (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={save.isPending}
                    key={action}
                    onClick={() => {
                      if (
                        window.confirm(
                          action === "delete"
                            ? "Permanently delete this task?"
                            : "Invalidate the previous link?",
                        )
                      )
                        save.mutate({ action, id: t.id });
                    }}
                  >
                    {action === "renew" ? "New link" : action === "delete" ? "Delete" : "Revoke"}
                  </Button>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function WorkPanel({ project }: { project?: string }) {
  const { isPrivate } = usePrivateMode();

  if (!isPrivate)
    return project ? (
      <p className="text-sm text-muted-foreground">Enable Show private to share a task.</p>
    ) : null;

  return project ? (
    <Shared key={project} project={project} />
  ) : (
    <div className="my-5 grid gap-4 lg:grid-cols-2">
      <Pulls />
      <Shared />
    </div>
  );
}
