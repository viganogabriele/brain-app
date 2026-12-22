import type { Origin } from "@brain/shared";

/** Where a commit came from: the app, an agent run, a sync, or an outside edit. */
export function OriginBadge({ origin }: { origin: Origin }) {
  return (
    <span data-origin-badge={origin} data-tip={`Origin: ${origin}`}>
      {origin}
    </span>
  );
}
