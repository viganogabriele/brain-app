import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/problems")({ component: ProblemsPage });

function ProblemsPage() {
  return (
    <div className="p-4">
      <h1 className="text-xl font-semibold">Problems</h1>
    </div>
  );
}
