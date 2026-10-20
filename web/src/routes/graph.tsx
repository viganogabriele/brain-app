import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { GraphPage } from "../components/graph/graph-page.tsx";

export const Route = createFileRoute("/graph")({
  validateSearch: z.object({ focus: z.string().optional() }),
  component: GraphRoute,
});

function GraphRoute() {
  const { focus } = Route.useSearch();

  return <GraphPage focus={focus} />;
}
