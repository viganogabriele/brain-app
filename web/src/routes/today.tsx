import { createFileRoute } from "@tanstack/react-router";

import { ReadState } from "../components/collection/read-state.tsx";
import { TodayView } from "../components/today/today-view.tsx";
import { useMeta, useToday } from "../lib/queries.ts";

export const Route = createFileRoute("/today")({ component: TodayPage });

function TodayPage() {
  const meta = useMeta();
  const query = useToday();

  return (
    <>
      {!query.data && <h1 className="p-4 text-xl font-semibold">Today</h1>}
      <ReadState
        pending={query.isPending || meta.isPending}
        error={query.error ?? meta.error}
        retry={() => {
          void query.refetch();
          void meta.refetch();
        }}
      />
      {query.data && meta.data && (
        <TodayView data={query.data} collections={meta.data.collections} />
      )}
    </>
  );
}
