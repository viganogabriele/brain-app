import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  component: TodayPage,
});

function TodayPage() {
  return <main className="p-4">Today</main>;
}
