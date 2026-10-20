import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/graph")({ component: GraphPage });

function GraphPage() {
  return (
    <div className="p-4">
      <h1 className="text-xl font-semibold">Graph</h1>
    </div>
  );
}
