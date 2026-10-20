import { createFileRoute } from "@tanstack/react-router";

import { BrowseNav } from "../components/shell/navigation.tsx";
import { useMeta } from "../lib/queries.ts";

export const Route = createFileRoute("/browse")({ component: BrowsePage });

function BrowsePage() {
  const { data: meta } = useMeta();

  return meta ? <BrowseNav meta={meta} /> : null;
}
