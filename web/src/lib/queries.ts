import {
  AgendaEntrySchema,
  CommitSchema,
  DelegationRegisterSchema,
  GraphSchema,
  ItemDetailSchema,
  ItemSummarySchema,
  MetaSchema,
  ProblemSchema,
  ProjectIssueSchema,
  SearchResultSchema,
  TodaySchema,
} from "@brain/shared";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import type { z } from "zod";

import { createApiClient, itemApiPath } from "./api.ts";
import { VisibilityKeySchema, usePrivateMode } from "./private-mode.tsx";

export const queryKeys = {
  meta: (isPrivate = false) => ["meta", { private: isPrivate }] as const,
  collectionItems: (name: string, isPrivate = false) =>
    ["collectionItems", name, { private: isPrivate }] as const,
  notes: (isPrivate = false) => ["notes", { private: isPrivate }] as const,
  delegations: (isPrivate = false) => ["delegations", { private: isPrivate }] as const,
  item: (path: string, isPrivate = false) => ["item", path, { private: isPrivate }] as const,
  today: (isPrivate = false) => ["today", { private: isPrivate }] as const,
  agenda: (from: string, to: string, isPrivate = false) =>
    ["agenda", from, to, { private: isPrivate }] as const,
  linkTargets: (isPrivate = false) => ["link-targets", { private: isPrivate }] as const,
  graph: (isPrivate = false) => ["graph", { private: isPrivate }] as const,
  search: (q: string, isPrivate = false) => ["search", q, { private: isPrivate }] as const,
  problems: (isPrivate = false) => ["problems", { private: isPrivate }] as const,
  changes: (path?: string, isPrivate = false) => ["changes", path, { private: isPrivate }] as const,
};

const FetchContext = createContext<typeof fetch | undefined>(undefined);

export function ApiProvider({
  children,
  fetch: fetcher,
}: {
  children: ReactNode;
  fetch?: typeof fetch;
}) {
  return createElement(FetchContext.Provider, { value: fetcher }, children);
}

function useTransport() {
  return useContext(FetchContext);
}

export function useApiClient() {
  const { isPrivate } = usePrivateMode();
  const fetcher = useContext(FetchContext);

  return useMemo(
    () => createApiClient({ fetch: fetcher, isPrivate: () => isPrivate }),
    [fetcher, isPrivate],
  );
}

function useRead<T>(
  key: readonly unknown[],
  path: string,
  schema: z.ZodType<T>,
  query?: Record<string, string>,
  enabled = true,
) {
  const fetcher = useTransport();

  return useQuery({
    queryKey: key,
    enabled,
    queryFn: ({ queryKey }) => {
      const visibility = VisibilityKeySchema.parse(queryKey.at(-1));

      return createApiClient({ fetch: fetcher, isPrivate: () => visibility.private }).get(
        path,
        schema,
        query,
      );
    },
    placeholderData: path === "meta" ? keepPreviousData : undefined,
    // Server-sent events invalidate queries when the vault changes, so data stays fresh until then.
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useMeta() {
  const { isPrivate } = usePrivateMode();

  return useRead(queryKeys.meta(isPrivate), "meta", MetaSchema);
}

export function useCollectionItems(name: string) {
  const { isPrivate } = usePrivateMode();

  return useRead(
    queryKeys.collectionItems(name, isPrivate),
    `collections/${encodeURIComponent(name)}/items`,
    ItemSummarySchema.array(),
    undefined,
    // Widgets not yet pointed at a collection ask for nothing.
    name !== "",
  );
}

export function useNotes() {
  const { isPrivate } = usePrivateMode();

  return useRead(queryKeys.notes(isPrivate), "notes", ItemSummarySchema.array());
}

export function useDelegations(enabled = true) {
  const { isPrivate } = usePrivateMode();

  return useRead(
    queryKeys.delegations(isPrivate),
    "delegations",
    DelegationRegisterSchema,
    undefined,
    enabled,
  );
}

export function useItem(path: string) {
  const { isPrivate } = usePrivateMode();

  return useRead(queryKeys.item(path, isPrivate), itemApiPath(path), ItemDetailSchema);
}

export function useToday() {
  const { isPrivate } = usePrivateMode();

  return useRead(queryKeys.today(isPrivate), "today", TodaySchema);
}

export function useAgenda(from: string, to: string) {
  const { isPrivate } = usePrivateMode();

  return useRead(queryKeys.agenda(from, to, isPrivate), "agenda", AgendaEntrySchema.array(), {
    from,
    to,
  });
}

export function useGraph() {
  const { isPrivate } = usePrivateMode();

  return useRead(queryKeys.graph(isPrivate), "graph", GraphSchema);
}

export function useSearch(q: string) {
  const { isPrivate } = usePrivateMode();

  return useRead(queryKeys.search(q, isPrivate), "search", SearchResultSchema.array(), { q });
}

export function useProblems() {
  const { isPrivate } = usePrivateMode();

  return useRead(queryKeys.problems(isPrivate), "problems", ProblemSchema.array());
}

export function useChanges(path?: string) {
  const { isPrivate } = usePrivateMode();

  return useRead(
    queryKeys.changes(path, isPrivate),
    "changes",
    CommitSchema.array(),
    path === undefined ? undefined : { path },
  );
}

export function useLinkTargets() {
  const { isPrivate } = usePrivateMode();

  return useRead(queryKeys.linkTargets(isPrivate), "link-targets", GraphSchema.shape.nodes);
}

/** A page the navigation can warm before it is opened. */
export type PrefetchTarget =
  | { to: string; params?: undefined }
  | { to: "/c/$name"; params: { name: string } };

/**
 * Starts loading the data a page reads first, so following a link shows it at once instead of a
 * loading state. Queries already in the cache are left alone (they stay fresh through server events).
 */
export function usePrefetchPage() {
  const client = useQueryClient();
  const fetcher = useTransport();
  const { isPrivate } = usePrivateMode();

  return useCallback(
    (target: PrefetchTarget) => {
      const api = createApiClient({ fetch: fetcher, isPrivate: () => isPrivate });

      const warm = <T>(key: readonly unknown[], path: string, schema: z.ZodType<T>) =>
        void client.prefetchQuery({
          queryKey: key,
          queryFn: () => api.get(path, schema),
          staleTime: Number.POSITIVE_INFINITY,
        });

      if (target.to === "/c/$name" && target.params)
        warm(
          queryKeys.collectionItems(target.params.name, isPrivate),
          `collections/${encodeURIComponent(target.params.name)}/items`,
          ItemSummarySchema.array(),
        );
      else if (target.to === "/today") warm(queryKeys.today(isPrivate), "today", TodaySchema);
      else if (target.to === "/graph") warm(queryKeys.graph(isPrivate), "graph", GraphSchema);
      else if (target.to === "/notes")
        warm(queryKeys.notes(isPrivate), "notes", ItemSummarySchema.array());
      else if (target.to === "/documents")
        warm(queryKeys.linkTargets(isPrivate), "link-targets", GraphSchema.shape.nodes);
      else if (target.to === "/problems")
        warm(queryKeys.problems(isPrivate), "problems", ProblemSchema.array());
      else if (target.to === "/issues")
        warm(["issues", { private: isPrivate }], "issues", ProjectIssueSchema.array());
      else if (target.to === "/delegations")
        warm(queryKeys.delegations(isPrivate), "delegations", DelegationRegisterSchema);
    },
    [client, fetcher, isPrivate],
  );
}
