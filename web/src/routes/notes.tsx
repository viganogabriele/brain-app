import { z } from "zod";
import { ScrollArea } from "../components/ui/scroll-area.tsx";
import "../components/collection/collection.css";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight, ChevronRight, FileText, Folder, FolderOpen } from "lucide-react";
import { useState } from "react";
import { linkKey, type ItemSummary } from "@brain/shared";
import { PageHeader } from "../components/ui/page-header.tsx";
import { Input } from "../components/ui/input.tsx";
import { Button } from "../components/ui/button.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { Markdown, displayBody } from "../components/markdown/markdown.tsx";
import { SourceEditor } from "../components/edit/source-editor.tsx";
import { useItem, useNotes } from "../lib/queries.ts";

export const Route = createFileRoute("/notes")({
  component: NotesPage,
  validateSearch: z.object({ note: z.string().optional() }),
});

interface Folder {
  name: string;
  path: string;
  folders: Folder[];
  notes: ItemSummary[];
}

function sort(folder: Folder) {
  folder.folders.sort((a, b) => a.name.localeCompare(b.name));
  folder.notes.sort((a, b) => a.title.localeCompare(b.title));
  folder.folders.forEach(sort);
}

function buildTree(items: ItemSummary[]): Folder {
  const root: Folder = { name: "", path: "", folders: [], notes: [] };

  for (const item of items) {
    const parts = item.path.split("/").slice(0, -1);
    let folder = root;

    for (const part of parts) {
      const path = folder.path ? `${folder.path}/${part}` : part;
      let next = folder.folders.find((entry) => entry.name === part);

      if (!next) {
        next = { name: part, path, folders: [], notes: [] };
        folder.folders.push(next);
      }

      folder = next;
    }

    folder.notes.push(item);
  }

  sort(root);

  return root;
}

function countNotes(folder: Folder): number {
  return folder.notes.length + folder.folders.reduce((sum, entry) => sum + countNotes(entry), 0);
}

function NoteButton({
  item,
  active,
  showPath,
  onSelect,
}: {
  item: ItemSummary;
  active: boolean;
  showPath?: boolean;
  onSelect: (path: string) => void;
}) {
  return (
    <button
      type="button"
      className="note-choice"
      aria-label={`Open note: ${item.title}`}
      aria-pressed={active}
      onClick={() => onSelect(item.path)}
    >
      <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{item.title}</span>
        {showPath && (
          <span className="block truncate text-xs text-muted-foreground">{item.path}</span>
        )}
      </span>
    </button>
  );
}

function FolderNode({
  folder,
  active,
  open,
  toggle,
  onSelect,
}: {
  folder: Folder;
  active?: string;
  open: Set<string>;
  toggle: (path: string) => void;
  onSelect: (path: string) => void;
}) {
  const expanded = open.has(folder.path);

  return (
    <li>
      <button
        type="button"
        className="note-folder"
        aria-expanded={expanded}
        onClick={() => toggle(folder.path)}
      >
        <ChevronRight
          aria-hidden="true"
          className={expanded ? "size-4 shrink-0 rotate-90" : "size-4 shrink-0"}
        />
        {expanded ? (
          <FolderOpen aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <Folder aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1 truncate">{folder.name}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{countNotes(folder)}</span>
      </button>
      {expanded && (
        <TreeLevel
          folder={folder}

          active={active}
          open={open}
          toggle={toggle}
          onSelect={onSelect}
        />
      )}
    </li>
  );
}

function TreeLevel({
  folder,
  active,
  open,
  toggle,
  onSelect,
}: {
  folder: Folder;
  active?: string;
  open: Set<string>;
  toggle: (path: string) => void;
  onSelect: (path: string) => void;
}) {
  return (
    <ul>
      {folder.folders.map((entry) => (
        <FolderNode
          key={entry.path}
          folder={entry}

          active={active}
          open={open}
          toggle={toggle}
          onSelect={onSelect}
        />
      ))}
      {folder.notes.map((item) => (
        <li key={item.path}>
          <NoteButton
            item={item}

            active={active === item.path}
            onSelect={onSelect}
          />
        </li>
      ))}
    </ul>
  );
}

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

function ancestors(path: string): string[] {
  const parts = path.split("/").slice(0, -1);

  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

function NotesPage() {
  const query = useNotes();
  const navigate = Route.useNavigate();
  const { note: selected } = Route.useSearch();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set(ancestors(selected ?? "")));
  const all = query.data ?? [];
  const active = selected ?? all.find((item) => !item.path.includes("/"))?.path ?? all[0]?.path;

  const matches = search
    ? all.filter((item) =>
        `${item.title} ${item.path}`.toLowerCase().includes(search.toLowerCase()),
      )
    : [];

  function select(path: string) {
    setOpen((current) => new Set([...current, ...ancestors(path)]));
    void navigate({ search: { note: path } });
  }

  function toggle(path: string) {
    setOpen((current) => {
      const next = new Set(current);

      if (next.has(path)) next.delete(path);
      else next.add(path);

      return next;
    });
  }

  return (
    <div className="page-content">
      <PageHeader title="Notes" count={query.data?.length} />
      <ReadState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      <div className="notes-workspace" data-note-selected={Boolean(selected)}>
        <aside className="note-library" aria-label="Note library">
          <Input
            type="search"
            aria-label="Search notes"
            placeholder="Find a note…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <ScrollArea variant="notes">
            <nav className="note-directory" aria-label="Notes">
              {search ? (
                <ul>
                  {matches.map((item) => (
                    <li key={item.path}>
                      <NoteButton
                        item={item}

                        active={active === item.path}
                        showPath
                        onSelect={select}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <TreeLevel
                  folder={buildTree(all)}

                  active={active}
                  open={open}
                  toggle={toggle}
                  onSelect={select}
                />
              )}
              {search && !matches.length && (
                <p className="p-4 text-sm text-muted-foreground">No matching notes.</p>
              )}
              {!search && !all.length && !query.isPending && (
                <p className="p-4 text-sm text-muted-foreground">No notes yet.</p>
              )}
            </nav>
          </ScrollArea>
        </aside>
        <div className="min-w-0" data-note-pane>
          {selected && (
            <div className="mb-4 md:hidden">
              <Button variant="ghost" onClick={() => void navigate({ search: {} })}>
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
