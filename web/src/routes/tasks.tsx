import { createFileRoute } from "@tanstack/react-router";

import { CollectionView } from "../components/collection/collection-view.tsx";
import { collectionSearchSchema } from "../components/collection/model.ts";
import { PageHeader } from "../components/ui/page-header.tsx";
import { ReadState } from "../components/collection/read-state.tsx";
import { useMeta } from "../lib/queries.ts";

export const Route = createFileRoute("/tasks")({
  validateSearch: collectionSearchSchema,
  component: TasksPage,
});

function TasksPage() {
  const meta = useMeta();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tasks = meta.data?.collections.filter((collection) => collection.doneField);

  return (
    <>
      <ReadState pending={meta.isPending} error={meta.error} retry={() => void meta.refetch()} />
      {tasks?.length === 0 && (
        <div className="page-content">
          <PageHeader title="Tasks" description="A dedicated place for your next actions." />
          <p className="empty-state">
            No task collection yet. Add a tasks folder with a done field to your vault to get
            started.
          </p>
        </div>
      )}
      {tasks?.map((collection) => (
        <CollectionView
          key={collection.name}
          collection={{ ...collection, label: tasks.length === 1 ? "Tasks" : collection.label }}
          today={meta.data?.today ?? ""}
          search={search}
          onSearch={(next) => void navigate({ search: next, replace: true })}
        />
      ))}
    </>
  );
}
