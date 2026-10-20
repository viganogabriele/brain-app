import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/items/$")({ component: ItemPage });

function ItemPage() {
  const { _splat } = Route.useParams();

  return (
    <div className="p-4">
      <h1 className="text-xl font-semibold">Item</h1>
      <p className="mt-2 break-all font-mono">{_splat}</p>
    </div>
  );
}
