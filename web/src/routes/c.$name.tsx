import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/c/$name")({ component: CollectionPage });

function CollectionPage() {
  const { name } = Route.useParams();

  return (
    <div className="p-4">
      <h1 className="text-xl font-semibold">Collection</h1>
      <p className="mt-2 font-mono">{name}</p>
    </div>
  );
}
