import { useLocation } from "@tanstack/react-router";

import { LoadError, PageSkeleton, layoutFor } from "../shell/page-state.tsx";

export function ReadState({
  pending,
  error,
  retry,
}: {
  pending: boolean;
  error: Error | null;
  retry: () => void;
}) {
  const pathname = useLocation({ select: (location) => location.pathname });

  if (error) return <LoadError error={error} retry={retry} />;

  if (pending) return <PageSkeleton layout={layoutFor(pathname)} />;

  return null;
}
