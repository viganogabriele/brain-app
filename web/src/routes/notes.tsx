import "../components/collection/collection.css";

import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight, FileText, Search } from "lucide-react";
import { useState } from "react";

import { PageHeader } from "../components/ui/page-header.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { useNotes } from "../lib/queries.ts";

export const Route = createFileRoute("/notes")({ component: NotesPage });

function NotesPage() {
  const query = useNotes();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(30);

  const items = query.data?.filter((item) =>
    `${item.title} ${item.path}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );

  return (
    <div className="page-content">
      <PageHeader
        title="Notes"
        count={items?.length}
        description="A quiet place to read, connect, and refine your thoughts."
      />
      <div className="relative max-w-md">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <div data-collection-search>
          <input
            type="search"
            className="app-control w-full"
            aria-label="Search notes"
            placeholder="Find a note…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setLimit(30);
            }}
          />
        </div>
      </div>
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {items &&
        (items.length ? (
          <div className="note-list">
            {items.slice(0, limit).map((item) => (
              <Link
                key={item.path}
                aria-label={item.title}
                to="/items/$"
                params={{ _splat: item.path }}
                className="note-row"
              >
                <FileText aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block break-words font-medium">{item.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.path}</span>
                </span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </Link>
            ))}
            {items.length > limit && (
              <button
                type="button"
                className="app-disclosure w-full"
                onClick={() => setLimit(limit + 30)}
              >
                Show more notes ({items.length - limit} remaining)
              </button>
            )}
          </div>
        ) : (
          <p className="empty-state">{search ? "No matching notes." : "No notes yet."}</p>
        ))}
    </div>
  );
}
