import { createFileRoute, Navigate } from "@tanstack/react-router";

import { CollectionView } from "../components/collection/collection-view.tsx";
import { collectionSearchSchema } from "../components/collection/model.ts";
import { ReadState } from "../components/collection/read-state.tsx";
import { useMeta } from "../lib/queries.ts";

export const Route = createFileRoute("/c/$name")({
  validateSearch: collectionSearchSchema,
  component: CollectionPage,
});

function CollectionPage() {
  const { name } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const meta = useMeta();
  const collection = meta.data?.collections.find((candidate) => candidate.name === name);

  if (!meta.data)
    return (
      <ReadState
        pending={meta.isPending}
        error={meta.error}
        retry={() => {
          void meta.refetch();
        }}
      />
    );

  if (!collection) return <p className="p-4">Collection not found.</p>;

  if (collection.doneField) return <Navigate to="/tasks" replace />;

  return (
    <CollectionView
      key={name}
      collection={collection}
      today={meta.data.today}
      search={search}
      onSearch={(next) => {
        void navigate({ search: next, replace: true });
      }}
    />
  );
}
