import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/notes")({ component: NotesPage });

function NotesPage() {
  return (
    <div className="p-4">
      <h1 className="text-xl font-semibold">Notes</h1>
    </div>
  );
}
