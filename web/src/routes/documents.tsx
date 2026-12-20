import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { DocumentRow, DocumentPicker, documents } from "../components/documents.tsx";
import { useLinkTargets } from "../lib/queries.ts";
import { useTasks } from "../lib/tasks.ts";
import { PageHeader } from "../components/ui/page-header.tsx";
import { Input } from "../components/ui/input.tsx";

export const Route = createFileRoute("/documents")({ component: Documents });

function Documents() {
  const targets = useLinkTargets();
  const tasks = useTasks();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const items = documents(targets.data);

  const visible = items.filter(
    (item) =>
      (!category || item.id.split("/")[1] === category) &&
      (item.title + " " + item.id).toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="page-content space-y-5">
      <PageHeader title="Documents" count={items.length}>
        <DocumentPicker />
      </PageHeader>
      <div className="flex gap-3">
        <Input
          aria-label="Search documents"
          placeholder="Search documents…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Category"
          className="max-w-1/2 rounded-xl border bg-card px-3 text-sm"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All categories</option>
          {[...new Set(items.map((item) => item.id.split("/")[1]))].map((folder) => (
            <option key={folder}>{folder}</option>
          ))}
        </select>
      </div>
      {targets.isLoading
        ? "Loading…"
        : (targets.error?.message ?? (!visible.length ? "No documents found." : null))}
      <div className="divide-y">
        {visible.map((item) => {
          const linked = tasks.data?.filter((task) => task.attachments?.includes(item.id));

          return (
            <div key={item.id} className="py-3">
              <DocumentRow path={item.id} title={item.title} />
              <p className="break-all text-xs text-muted-foreground">{item.id}</p>
              {!!linked?.length && (
                <p className="mt-1 text-sm">
                  Tasks · {linked.map((task) => task.title).join(", ")}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
