import "../components/collection/collection.css";

import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { ItemTitle } from "../components/collection/item-card.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table.tsx";
import { useNotes } from "../lib/queries.ts";

export const Route = createFileRoute("/notes")({ component: NotesPage });

function NotesPage() {
  const query = useNotes();
  const [search, setSearch] = useState("");

  const items = query.data?.filter((item) =>
    `${item.title} ${item.path}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );

  return (
    <div className="min-w-0 space-y-5 p-4 md:p-6">
      <header className="flex items-center justify-between border-b pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Notes</h1>
          {items && <p className="mt-1 text-sm text-muted-foreground">{items.length} notes</p>}
        </div>
      </header>
      <input
        type="text"
        className="min-h-11 w-full max-w-xl rounded-md border border-input bg-muted px-3 text-sm disabled:opacity-50"
        aria-label="Search notes"
        placeholder="Search notes…"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <ReadState
        pending={query.isPending}
        error={query.error}
        retry={() => {
          void query.refetch();
        }}
      />
      {items &&
        (items.length ? (
          <>
            <div
              data-ui="notes-table"
              className="hidden overflow-x-auto rounded-lg border md:block"
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Path</TableHead>
                    <TableHead>Links</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.path}>
                      <TableCell>
                        <ItemTitle item={item} />
                      </TableCell>
                      <TableCell>
                        <span
                          className="block truncate font-mono text-sm text-muted-foreground"
                          title={item.path}
                        >
                          {item.path}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="font-mono">{item.linkCount}</span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="space-y-2 md:hidden">
              {items.map((item) => (
                <article className="min-w-0 rounded-lg border bg-card p-3" key={item.path}>
                  <ItemTitle item={item} />
                  <p
                    className="mt-1 break-all font-mono text-xs text-muted-foreground"
                    title={item.path}
                  >
                    {item.path}
                  </p>
                  <p className="mt-2 text-xs text-subtle-foreground">{item.linkCount} links</p>
                </article>
              ))}
            </div>
          </>
        ) : (
          <p className="text-muted-foreground">{search ? "No matching notes." : "No notes."}</p>
        ))}
    </div>
  );
}
