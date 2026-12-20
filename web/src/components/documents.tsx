import { z } from "zod";
import { useState } from "react";
import { Download, FileText, X } from "lucide-react";
import { toast } from "sonner";
import { ItemDetailSchema, type ItemDetail, type GraphNode } from "@brain/shared";
import { useApiClient, useItem, useLinkTargets } from "../lib/queries.ts";
import { itemApiPath } from "../lib/api.ts";
import { useCreateDocument, useSetField } from "../lib/ops.ts";
import { itemLinkResolver } from "../lib/item-links.ts";
import { SourceEditor } from "./edit/source-editor.tsx";
import { Markdown, displayBody } from "./markdown/markdown.tsx";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "./ui/sheet.tsx";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./ui/dialog.tsx";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";
import { Textarea } from "./ui/textarea.tsx";

function Reader({ path }: { path: string }) {
  const query = useItem(path);
  const item = query.data;

  return (
    <SheetContent>
      <div className="overflow-y-auto break-words">
        <SheetHeader>
          <SheetTitle>{item?.title ?? "Document"}</SheetTitle>
          <SheetDescription>{path}</SheetDescription>
        </SheetHeader>
        <div className="min-w-0 space-y-4 px-6 pb-8">
          {query.error?.message}
          {query.isLoading && "Loading…"}
          {item && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={item.source === null}
                onClick={() => {
                  if (item.source !== null)
                    void navigator.clipboard.writeText(item.source).then(
                      () => toast.success("Markdown copied"),
                      () => toast.error("Copy unavailable"),
                    );
                }}
              >
                Copy Markdown
              </Button>
              <SourceEditor item={item} resolve={itemLinkResolver(item)}>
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
  const name = path.split("/").at(-1);

  async function download() {
    try {
      const item = await api.get(itemApiPath(path), ItemDetailSchema);

      if (item.source === null) throw new Error("Turn on Show private to download the original.");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([item.source], { type: "text/markdown;charset=utf-8" }),
      );
      link.download = name ?? "document.md";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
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
        title={path}
        className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-primary hover:underline"
        onClick={() => setOpen(true)}
      >
        <FileText className="size-4 shrink-0" />
        <span className="truncate">{title ?? name}</span>
      </button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={"Download " + name}
        onClick={download}
      >
        <Download />
      </Button>
      {remove && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={"Unlink " + name}
          onClick={remove}
        >
          <X />
        </Button>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        {open && <Reader path={path} />}
      </Sheet>
    </div>
  );
}

export function Attachments({
  paths = [],
  onChange,
}: {
  paths?: string[];
  onChange?: (paths: string[]) => void;
}) {
  return (
    <>
      {paths.map((path) => (
        <DocumentRow
          key={path}
          path={path}
          remove={onChange ? () => onChange(paths.filter((p) => p !== path)) : undefined}
        />
      ))}
      {onChange && <DocumentPicker attach={(path) => onChange([...new Set([...paths, path])])} />}
    </>
  );
}

export function DocumentPicker({ attach }: { attach?: (path: string) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        {attach ? "Attach document" : "Add document"}
      </Button>
      <DialogContent>
        {open && (
          <DocumentForm
            existing={!!attach}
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

function DocumentForm({ existing, finish }: { existing: boolean; finish: (path: string) => void }) {
  const create = useCreateDocument();
  const targets = useLinkTargets();
  const [category, setCategory] = useState("inbox");
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [search, setSearch] = useState("");
  const [upload, setUpload] = useState(false);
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
      setUpload(true);
    } catch {
      toast.error("Choose a UTF-8 Markdown file");
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-3" onKeyDown={(event) => event.stopPropagation()}>
      <DialogTitle>{existing ? "Attach document" : "Add document"}</DialogTitle>
      <DialogDescription>
        New files are saved in documents/ even if you cancel the task.
      </DialogDescription>
      {existing && (
        <>
          <Input
            placeholder="Find existing Markdown…"
            aria-label="Find existing Markdown"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="max-h-32 overflow-auto">
            {targets.data
              ?.filter((item) =>
                (item.title + " " + item.id).toLowerCase().includes(search.toLowerCase()),
              )
              .map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className="block w-full truncate rounded px-2 py-1 text-left text-sm hover:bg-muted"
                  onClick={() => finish(item.id)}
                >
                  {item.id}
                </button>
              ))}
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
        {reading ? "Reading…" : "Drop a .md file here or choose a file"}
        <input
          type="file"
          accept=".md"
          className="sr-only"
          onChange={(e) => void load(e.target.files?.[0])}
        />
      </label>
      <label>
        Category
        <Input value={category} onChange={(e) => setCategory(e.target.value)} />
      </label>
      <Input
        aria-label="File name"
        placeholder="File name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {!upload && (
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
        {upload ? "Upload" : "Create document"}
      </Button>
    </div>
  );
}

export function documents(nodes: GraphNode[] = []) {
  return nodes
    .filter((node) => node.id.startsWith("documents/"))
    .toSorted((a, b) => (b.modified ?? 0) - (a.modified ?? 0));
}

export function ProjectDocuments({ item }: { item: ItemDetail }) {
  const write = useSetField();

  const links = z
    .array(z.string().startsWith("[[").endsWith("]]"))
    .safeParse(item.fields.brain_documents ?? []);

  if (!links.success) return null;
  const paths = links.data.map((link) => link.slice(2, -2));

  function update(next: string[]) {
    write.mutate({
      path: item.path,
      key: "brain_documents",
      baseHash: item.hash,
      value: next.map((path) => "[[" + path + "]]"),
    });
  }

  const editable = !item.readonly && item.source !== null && !write.isPending;

  return (
    <section className="space-y-2">
      <h2 className="font-medium">Documents</h2>
      <Attachments paths={paths} onChange={editable ? update : undefined} />
    </section>
  );
}

export function RecentDocuments() {
  const query = useLinkTargets();
  const recent = documents(query.data).slice(0, 5);

  return (
    <div>
      {recent.map((node) => (
        <DocumentRow key={node.id} path={node.id} title={node.title} />
      ))}
      <DocumentPicker />
    </div>
  );
}
