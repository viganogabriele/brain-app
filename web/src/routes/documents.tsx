import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import {
  DocumentRow,
  DocumentPicker,
  documentCategory,
  documents,
} from "../components/documents.tsx";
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

  const categories = [
    ...new Set(
      items.flatMap((item) => {
        const folder = documentCategory(item.id);

        return folder ? [folder] : [];
      }),
    ),
  ].toSorted((a, b) => a.localeCompare(b));

  const activeCategory = categories.includes(category) ? category : "";

  const visible = items.filter(
    (item) =>
      (!activeCategory || documentCategory(item.id) === activeCategory) &&
      `${item.title} ${item.id}`.toLowerCase().includes(search.trim().toLowerCase()),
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
          value={activeCategory}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All categories</option>
          {categories.map((folder) => (
            <option key={folder} value={folder}>
              {folder}
            </option>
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
