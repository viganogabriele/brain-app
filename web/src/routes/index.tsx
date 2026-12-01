import { createFileRoute } from "@tanstack/react-router";

import { DashboardRoute } from "../components/cockpit/dashboard-page.tsx";

export const Route = createFileRoute("/")({ component: () => <DashboardRoute name={null} /> });
