import "../components/collection/collection.css";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight, FileText } from "lucide-react";
import { useState } from "react";
import { linkKey } from "@brain/shared";
import { PageHeader } from "../components/ui/page-header.tsx";
import { Input } from "../components/ui/input.tsx";
import { Button } from "../components/ui/button.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { Markdown, displayBody } from "../components/markdown/markdown.tsx";
import { SourceEditor } from "../components/edit/source-editor.tsx";
import { useItem, useNotes } from "../lib/queries.ts";

export const Route = createFileRoute("/notes")({ component: NotesPage });

function NoteReader({ path }: { path: string }) {
  const query = useItem(path);
  const item = query.data;

  return (
    <section className="note-reader" aria-label="Note reader">
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {item && (
        <>
          <div className="section-heading">
            <div className="min-w-0">
              <p className="eyebrow">{item.path}</p>
              <h2 className="break-words text-2xl font-semibold">{item.title}</h2>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/items/$" params={{ _splat: item.path }}>
                Open page
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
          <SourceEditor
            key={item.path}
            item={item}
            resolve={(target) => {
              const link = item.links.find((entry) => linkKey(entry.target) === linkKey(target));

              if (!link?.resolved) return null;

              return {
                path: link.resolved,
                title:
                  item.linked.find((entry) => entry.item.path === link.resolved)?.item.title ??
                  link.target,
              };
            }}
          >
            <Markdown
              text={displayBody(item.body, item.title)}
              resolve={(target) => {
                const link = item.links.find((entry) => linkKey(entry.target) === linkKey(target));

                if (!link?.resolved) return null;

                return {
                  path: link.resolved,
                  title:
                    item.linked.find((entry) => entry.item.path === link.resolved)?.item.title ??
                    link.target,
                };
              }}
            />
          </SourceEditor>
        </>
      )}
    </section>
  );
}

function NotesPage() {
  const query = useNotes();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string>();
  const [limit, setLimit] = useState(30);

  const items =
    query.data?.filter((item) =>
      `${item.title} ${item.path}`.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];

  const active = selected ?? items.find((item) => item.path.includes("/"))?.path ?? items[0]?.path;

  return (
    <div className="page-content">
      <PageHeader
        title="Notes"
        count={query.data?.length}
        description="Read your Markdown, then refine it in place."
      />
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      <div className="notes-workspace" data-note-selected={Boolean(selected)}>
        <aside className="note-library" aria-label="Note library">
          <Input
            type="search"
            aria-label="Search notes"
            placeholder="Find a note…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setLimit(30);
            }}
          />
          <div className="note-directory">
            {items.slice(0, limit).map((item) => (
              <button
                key={item.path}
                type="button"
                className="note-choice"
                aria-label={`Open note: ${item.title}`}
                aria-pressed={active === item.path}
                onClick={() => setSelected(item.path)}
              >
                <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block break-words font-medium">{item.title}</span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">
                    {item.path}
                  </span>
                </span>
              </button>
            ))}
            {items.length > limit && (
              <Button variant="ghost" onClick={() => setLimit(limit + 30)}>
                Show more notes
              </Button>
            )}
            {!items.length && !query.isPending && (
              <p className="p-4 text-sm text-muted-foreground">
                {search ? "No matching notes." : "No notes yet."}
              </p>
            )}
          </div>
        </aside>
        <div className="min-w-0" data-note-pane>
          {selected && (
            <div className="mb-4 md:hidden">
              <Button variant="ghost" onClick={() => setSelected(undefined)}>
                <ArrowLeft aria-hidden="true" />
                All notes
              </Button>
            </div>
          )}
          {active && <NoteReader key={active} path={active} />}
        </div>
      </div>
    </div>
  );
}
