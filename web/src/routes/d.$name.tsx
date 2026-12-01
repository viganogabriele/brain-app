import { createFileRoute } from "@tanstack/react-router";

import { DashboardRoute } from "../components/cockpit/dashboard-page.tsx";

export const Route = createFileRoute("/d/$name")({ component: NamedDashboard });

function NamedDashboard() {
  const { name } = Route.useParams();

  return <DashboardRoute name={name} />;
}
