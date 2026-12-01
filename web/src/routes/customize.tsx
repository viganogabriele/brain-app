import { createFileRoute } from "@tanstack/react-router";

import { ThemeStudio } from "../components/cockpit/theme-studio.tsx";

export const Route = createFileRoute("/customize")({ component: ThemeStudio });
