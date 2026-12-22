import { ServerEventSchema, type Meta, type SessionInfo } from "@brain/shared";
import { useQueryClient, type Query } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { usePrivateMode } from "./private-mode.tsx";
import { readKeys } from "./ops.ts";
import { queryKeys } from "./queries.ts";
import { fetchSession, signInAgain } from "./session.ts";

export interface EventStream {
  addEventListener(type: string, listener: EventListener): void;
  close(): void;
  /** 2 (CLOSED) once the browser gave up, e.g. after a 401 when the session ended. */
  readonly readyState?: number;
}

const CLOSED = 2;
const RECONNECT_MS = 3000;

export type EventSourceFactory = (url: string) => EventStream;

const createEventSource: EventSourceFactory = (url) => new EventSource(url);

export function useSSE(
  factory: EventSourceFactory = createEventSource,
  checkSession: () => Promise<SessionInfo | null> = fetchSession,
) {
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();
  const lastVersion = useRef<number | undefined>(undefined);
  // Bumped to open a new stream when the browser stopped retrying the old one.
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const stream = factory(`/api/events${isPrivate ? "?private=1" : ""}`);
    const openedAt = Date.now();
    let greeted = false;

    const receive: EventListener = (message) => {
      if (!(message instanceof MessageEvent)) {
        return;
      }

      let event;

      try {
        event = ServerEventSchema.safeParse(JSON.parse(message.data));
      } catch {
        return;
      }

      if (!event.success) {
        return;
      }

      const data = event.data;

      // Optimistic task writes refresh the list themselves once the last one settles.
      if (data.type === "tasks" && client.isMutating({ mutationKey: ["tasks"] }) === 0)
        void client.invalidateQueries({ queryKey: ["tasks"] });

      // While the app is saving a cockpit file the save itself refreshes it when it settles.
      if (data.type === "cockpit" && client.isMutating({ mutationKey: ["cockpit-write"] }) === 0) {
        void client.invalidateQueries({ queryKey: ["cockpit"] });
      }

      if (data.type === "study" && client.isMutating({ mutationKey: ["study"] }) === 0)
        void client.invalidateQueries({ queryKey: ["study"] });

      if (data.type === "issues" && client.isMutating({ mutationKey: ["issues-write"] }) === 0) {
        void client.invalidateQueries({ queryKey: ["issues"] });
      }

      if (data.type === "hello") {
        // The first hello of a stream only refreshes what was loaded before it opened; data fetched
        // alongside it is current. A later hello is a reconnect: anything may have changed meanwhile.
        const reconnect = greeted;

        // A query still loading its first answer is current too: refetching it would only cancel it.
        const stale = (query: Query) =>
          reconnect ||
          (query.state.dataUpdatedAt < openedAt && query.state.fetchStatus !== "fetching");

        greeted = true;

        if (client.isMutating({ mutationKey: ["cockpit-write"] }) === 0)
          void client.invalidateQueries({ queryKey: ["cockpit"], predicate: stale });

        if (client.isMutating({ mutationKey: ["issues-write"] }) === 0)
          void client.invalidateQueries({ queryKey: ["issues"], predicate: stale });
        void client.invalidateQueries({ queryKey: ["tasks"], predicate: stale });
        void client.invalidateQueries({ queryKey: ["study"], predicate: stale });

        const previous =
          lastVersion.current ?? client.getQueryData<Meta>(queryKeys.meta(isPrivate))?.version;

        lastVersion.current = data.version;

        if (previous !== data.version) {
          void client.invalidateQueries({
            predicate: (query) => readKeys.has(String(query.queryKey[0])),
          });
        }
      } else if (data.type === "index") {
        lastVersion.current = data.version;
        void client.invalidateQueries({
          // Linked titles, inferred fields and privacy redaction can change even for untouched items.
          predicate: (query) => readKeys.has(String(query.queryKey[0])),
        });
      } else if (data.type === "sync") {
        client.setQueryData<Meta>(queryKeys.meta(isPrivate), (meta) =>
          meta ? { ...meta, sync: data.sync } : undefined,
        );
      }
    };

    for (const type of ["hello", "index", "sync", "tasks", "cockpit", "issues", "study"]) {
      stream.addEventListener(type, receive);
    }

    // A stream the browser closed (the server refused it: usually an ended session) is not retried by
    // EventSource itself. Sign in again if the session is gone; otherwise open a new one shortly.
    let retry: number | undefined;

    stream.addEventListener("error", () => {
      if (stream.readyState !== CLOSED || retry !== undefined) return;

      retry = window.setTimeout(() => {
        checkSession().then(
          (session) => {
            if (session === null) signInAgain();
            else setGeneration((value) => value + 1);
          },
          () => setGeneration((value) => value + 1),
        );
      }, RECONNECT_MS);
    });

    return () => {
      window.clearTimeout(retry);
      stream.close();
    };
  }, [client, factory, isPrivate, checkSession, generation]);
}
