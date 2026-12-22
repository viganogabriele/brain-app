import { createFileRoute } from "@tanstack/react-router";
import { FileText, Search } from "lucide-react";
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
import { EmptyState } from "../components/ui/empty-state.tsx";
import { SelectField } from "../components/ui/select-field.tsx";
import { ReadState } from "../components/collection/read-state.tsx";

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
    <div className="page-content">
      <PageHeader title="Documents" description="Markdown files to keep, read and link to tasks.">
        <DocumentPicker />
      </PageHeader>
      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <Input
              type="search"
              aria-label="Search documents"
              placeholder="Search documents…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {categories.length > 1 && (
            <SelectField
              label="Category"
              value={activeCategory}
              options={[
                { value: "", label: "All categories" },
                ...categories.map((folder) => ({ value: folder, label: folder })),
              ]}
              onChange={setCategory}
            />
          )}
        </div>
      )}
      <ReadState
        pending={targets.isPending}
        error={targets.error}
        retry={() => void targets.refetch()}
      />
      {targets.data && visible.length === 0 && (
        <EmptyState
          icon={items.length ? Search : FileText}
          title={items.length ? "No matching documents." : "No documents yet."}
          description={
            items.length
              ? undefined
              : "Upload a Markdown file or write one, then link it to any task."
          }
        />
      )}
      {visible.length > 0 && (
        <ul className="surface-panel divide-y px-4">
          {visible.map((item) => {
            const folder = documentCategory(item.id);
            const linked = tasks.data?.filter((task) => task.attachments?.includes(item.id)) ?? [];

            const about = [
              ...(folder ? [folder] : []),
              ...(linked.length
                ? [`Linked to ${linked.map((task) => `“${task.title}”`).join(", ")}`]
                : []),
            ].join(" · ");

            return (
              <li key={item.id} className="py-2">
                <DocumentRow path={item.id} title={item.title} />
                {about && <p className="truncate pl-6 text-xs text-muted-foreground">{about}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
