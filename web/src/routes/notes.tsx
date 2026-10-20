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
    <div className="space-y-4 p-4">
      <h1 className="text-xl font-semibold">Notes</h1>
      <input
        type="text"
        className="min-h-11 w-full rounded-md border border-input bg-muted px-3 text-sm disabled:opacity-50"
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
                    <span className="font-mono">{item.path}</span>
                  </TableCell>
                  <TableCell>
                    <span className="font-mono">{item.linkCount}</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-muted-foreground">{search ? "No matching notes." : "No notes."}</p>
        ))}
    </div>
  );
}
