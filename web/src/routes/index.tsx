import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  component: TodayPage,
});

function TodayPage() {
  return (
    <div className="p-4">
      <h1 className="text-xl font-semibold">Today</h1>
    </div>
  );
}
