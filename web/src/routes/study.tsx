import { createFileRoute } from "@tanstack/react-router";

import { StudyPage } from "../components/study/study-page.tsx";

export const Route = createFileRoute("/study")({ component: StudyPage });
