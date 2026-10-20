import { Skeleton } from "../ui/skeleton.tsx";

export function ReadState({
  pending,
  error,
  retry,
}: {
  pending: boolean;
  error: Error | null;
  retry: () => void;
}) {
  if (error)
    return (
      <div role="alert" className="space-y-2 p-4">
        <p>{error.message}</p>
        <button
          type="button"
          className="min-h-11 min-w-11 rounded-md border px-3 text-sm hover:bg-muted focus-visible:ring-2 aria-pressed:bg-muted disabled:opacity-50"
          onClick={retry}
        >
          Retry
        </button>
      </div>
    );

  if (pending)
    return (
      <div role="status" aria-label="Loading view" className="space-y-3 p-4">
        <div className="grid h-8 w-48">
          <Skeleton />
        </div>
        <div className="grid h-24 w-full">
          <Skeleton />
        </div>
      </div>
    );

  return null;
}
