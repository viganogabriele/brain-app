import { Button } from "../ui/button.tsx";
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
      <div role="alert" className="surface-panel space-y-4 p-6">
        <p>{error.message}</p>
        <Button type="button" variant="outline" onClick={retry}>
          Retry
        </Button>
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
