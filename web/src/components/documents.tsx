import { z } from "zod";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Copy, Download, FileText, Link2, X } from "lucide-react";
import { toast } from "sonner";
import { ItemDetailSchema, type ItemDetail, type GraphNode } from "@brain/shared";
import { useApiClient, useItem, useLinkTargets } from "../lib/queries.ts";
import { itemApiPath } from "../lib/api.ts";
import { useCreateDocument, useSetField } from "../lib/ops.ts";
import { itemLinkResolver } from "../lib/item-links.ts";
import { SourceEditor } from "./edit/source-editor.tsx";
import { Markdown, displayBody } from "./markdown/markdown.tsx";
import { WidgetEmpty, queryState } from "./cockpit/widgets/parts.tsx";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "./ui/sheet.tsx";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./ui/dialog.tsx";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";
import { Textarea } from "./ui/textarea.tsx";

function triggerMarkdownDownload(filename: string, source: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([source], { type: "text/markdown;charset=utf-8" }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function copyMarkdown(source: string) {
  const clipboard = navigator.clipboard;

  if (!clipboard?.writeText) {
    toast.error("Copy unavailable");

    return;
  }

  void clipboard.writeText(source).then(
    () => toast.success("Markdown copied"),
    () => toast.error("Copy unavailable"),
  );
}

/** One document in a side sheet; closed while `path` is null. */
export function DocumentReader({ path, onClose }: { path: string | null; onClose: () => void }) {
  return (
    <Sheet open={path !== null} onOpenChange={(open) => !open && onClose()}>
      {path !== null && <Reader path={path} />}
    </Sheet>
  );
}

function Reader({ path }: { path: string }) {
  const query = useItem(path);
  const item = query.data;
  const name = path.split("/").at(-1) ?? "document.md";

  return (
    <SheetContent data-wide>
      <div className="min-h-0 flex-1 overflow-y-auto break-words">
        <SheetHeader>
          <SheetTitle>{item?.title ?? "Document"}</SheetTitle>
          <SheetDescription>
            <span className="break-all">{path}</span>
          </SheetDescription>
        </SheetHeader>
        <div className="min-w-0 space-y-4 px-6 pb-8">
          {query.error && (
            <p role="alert" className="text-sm text-destructive">
              {query.error.message}
            </p>
          )}
          {query.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {item && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={item.source === null}
                  onClick={() => {
                    if (item.source !== null) copyMarkdown(item.source);
                  }}
                >
                  <Copy aria-hidden="true" className="size-3.5" />
                  Copy Markdown
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={item.source === null}
                  onClick={() => {
                    if (item.source !== null) triggerMarkdownDownload(name, item.source);
                  }}
                >
                  <Download aria-hidden="true" className="size-3.5" />
                  Download
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <Link to="/items/$" params={{ _splat: item.path }}>
                    Open page
                    <ArrowUpRight aria-hidden="true" className="size-3.5" />
                  </Link>
                </Button>
              </div>
              <SourceEditor key={item.path} item={item} resolve={itemLinkResolver(item)}>
                <Markdown
                  text={displayBody(item.body, item.title)}
                  resolve={itemLinkResolver(item)}
                />
              </SourceEditor>
            </>
          )}
        </div>
      </div>
    </SheetContent>
  );
}

export function DocumentRow({
  path,
  title,
  remove,
}: {
  path: string;
  title?: string;
  remove?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const api = useApiClient();
  const name = path.split("/").at(-1) ?? path;

  async function download() {
    try {
      const item = await api.get(itemApiPath(path), ItemDetailSchema);

      if (item.source === null) throw new Error("Turn on Show private to download the original.");
      triggerMarkdownDownload(name || "document.md", item.source);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Download failed");
    }
  }

  return (
    <div
      className="flex min-w-0 items-center gap-1 text-sm"
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        data-tip={path}
        className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-primary hover:underline"
        onClick={() => setOpen(true)}
      >
        <FileText aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate">{title ?? name}</span>
      </button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={"Download " + name}
        onClick={download}
      >
        <Download aria-hidden="true" />
      </Button>
      {remove && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={"Unlink " + name}
          onClick={remove}
        >
          <X aria-hidden="true" />
        </Button>
      )}
      <DocumentReader path={open ? path : null} onClose={() => setOpen(false)} />
    </div>
  );
}

export function Attachments({
  paths = [],
  onChange,
  label,
}: {
  paths?: string[];
  onChange?: (paths: string[]) => void;
  /** What the button that adds one says. */
  label?: string;
}) {
  const unique = [...new Set(paths)];

  return (
    <>
      {unique.map((path) => (
        <DocumentRow
          key={path}
          path={path}
          remove={onChange ? () => onChange(unique.filter((p) => p !== path)) : undefined}
        />
      ))}
      {onChange && (
        <DocumentPicker
          label={label}
          attached={unique}
          attach={(path) => {
            if (!unique.includes(path)) onChange([...unique, path]);
          }}
        />
      )}
    </>
  );
}

export function DocumentPicker({
  attach,
  attached = [],
  label = "Attach document",
}: {
  attach?: (path: string) => void;
  attached?: string[];
  label?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        {attach && <Link2 aria-hidden="true" />}
        {attach ? label : "Add document"}
      </Button>
      <DialogContent>
        {open && (
          <DocumentForm
            existing={!!attach}
            label={label}
            attached={attached}
            finish={(path) => {
              attach?.(path);
              setOpen(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DocumentForm({
  existing,
  label,
  attached,
  finish,
}: {
  existing: boolean;
  label: string;
  attached: string[];
  finish: (path: string) => void;
}) {
  const create = useCreateDocument();
  const targets = useLinkTargets();
  const [category, setCategory] = useState("inbox");
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [search, setSearch] = useState("");
  const [uploadedFile, setUploadedFile] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  async function load(file?: File) {
    if (!file || reading) return;

    if (!/\.md$/i.test(file.name)) {
      toast.error("Choose a Markdown (.md) file");

      return;
    }

    setReading(true);

    try {
      const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        await file.arrayBuffer(),
      );

      if (raw.includes("\0")) throw new Error();
      setName(file.name);
      setContent(raw);
      setUploadedFile(file.name);
    } catch {
      toast.error("Choose a UTF-8 Markdown file");
    } finally {
      setReading(false);
    }
  }

  const attachedSet = new Set(attached);
  const needle = search.trim().toLowerCase();

  const existingTargets = (targets.data ?? [])
    .filter(
      (item) =>
        !attachedSet.has(item.id) &&
        (!needle || `${item.title} ${item.id}`.toLowerCase().includes(needle)),
    )
    .toSorted((a, b) => {
      const aDoc = a.id.startsWith("documents/") ? 0 : 1;
      const bDoc = b.id.startsWith("documents/") ? 0 : 1;

      return aDoc - bDoc || (b.modified ?? 0) - (a.modified ?? 0) || a.id.localeCompare(b.id);
    });

  return (
    <div className="grid min-w-0 gap-3">
      <DialogTitle>{existing ? label : "Add document"}</DialogTitle>
      <DialogDescription>
        {existing
          ? "Pick an existing file, upload a .md file, or write Markdown. New files are saved in documents/."
          : "Upload a .md file or write Markdown to save it in documents/."}
      </DialogDescription>
      {existing && (
        <>
          <Input
            placeholder="Find existing Markdown…"
            aria-label="Find existing Markdown"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="max-h-36 overflow-auto rounded-xl border p-1">
            {existingTargets.length > 0 ? (
              existingTargets.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className="block w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted"
                  onClick={() => finish(item.id)}
                >
                  <span className="block truncate font-medium">{item.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.id}</span>
                </button>
              ))
            ) : (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">
                {targets.isLoading ? "Loading…" : "No matching files."}
              </p>
            )}
          </div>
        </>
      )}
      <label
        className="cursor-pointer rounded-xl border border-dashed p-4 text-center text-sm hover:bg-muted"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void load(e.dataTransfer.files[0]);
        }}
      >
        {reading
          ? "Reading…"
          : uploadedFile
            ? `Loaded ${uploadedFile} — drop or choose another .md file`
            : "Drop a .md file here or choose a file"}
        <input
          type="file"
          accept=".md"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void load(file);
          }}
        />
      </label>
      {uploadedFile && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="truncate">File ready to upload verbatim.</span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setUploadedFile(null);
            }}
          >
            Edit Markdown
          </Button>
        </div>
      )}
      <label className="grid gap-1 text-xs font-medium text-muted-foreground">
        Category
        <Input value={category} onChange={(e) => setCategory(e.target.value)} />
      </label>
      <Input
        aria-label="File name"
        placeholder="File name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {!uploadedFile && (
        <Textarea
          aria-label="Markdown"
          placeholder="Write Markdown…"
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
      )}
      <Button
        type="button"
        disabled={reading || create.isPending || !name.trim() || !category.trim()}
        onClick={() =>
          create.mutate(
            { name, category, content },
            {
              onSuccess: (result) => {
                if (result.path) finish(result.path);
              },
            },
          )
        }
      >
        {uploadedFile ? "Upload" : "Create document"}
      </Button>
    </div>
  );
}

export function documentCategory(path: string): string | null {
  const parts = path.split("/");

  return parts.length > 2 ? (parts[1] ?? null) : null;
}

export function documents(nodes: GraphNode[] = []) {
  return nodes
    .filter((node) => node.id.startsWith("documents/"))
    .toSorted((a, b) => (b.modified ?? 0) - (a.modified ?? 0) || a.id.localeCompare(b.id));
}

export function ProjectDocuments({ item }: { item: ItemDetail }) {
  const write = useSetField();

  const links = z
    .array(z.string().startsWith("[[").endsWith("]]"))
    .safeParse(item.fields.brain_documents ?? []);

  if (!links.success) return null;

  const resolvedByRaw = new Map(
    item.links.flatMap((ref) =>
      ref.field === "brain_documents" && ref.resolved ? [[ref.raw, ref.resolved] as const] : [],
    ),
  );

  const paths = [
    ...new Set(links.data.map((link) => resolvedByRaw.get(link) ?? link.slice(2, -2))),
  ];

  function update(next: string[]) {
    const deduplicated = [...new Set(next)];

    if (
      deduplicated.length === paths.length &&
      deduplicated.every((path, index) => path === paths[index])
    )
      return;

    write.mutate({
      path: item.path,
      key: "brain_documents",
      baseHash: item.hash,
      value: deduplicated.map((path) => "[[" + path + "]]"),
    });
  }

  const editable = !item.readonly && item.source !== null && !write.isPending;

  return (
    <section data-item-documents className="space-y-2">
      <h2 className="font-medium">Documents</h2>
      <Attachments paths={paths} onChange={editable ? update : undefined} />
    </section>
  );
}

export function RecentDocuments() {
  const query = useLinkTargets();
  const state = queryState(query);

  if (state) return state;

  const recent = documents(query.data).slice(0, 5);

  if (!recent.length) {
    return (
      <WidgetEmpty icon={<FileText className="size-5" />} action={<DocumentPicker />}>
        No documents yet. Upload or write a Markdown guide.
      </WidgetEmpty>
    );
  }

  return (
    <div className="space-y-2">
      <div>
        {recent.map((node) => (
          <DocumentRow key={node.id} path={node.id} title={node.title} />
        ))}
      </div>
      <DocumentPicker />
    </div>
  );
}
