import { ServerEventSchema, type Meta, type ServerEvent } from "@brain/shared";
import { useQueryClient, type Query } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { usePrivateMode } from "./private-mode.tsx";
import { readKeys } from "./ops.ts";
import { queryKeys } from "./queries.ts";

export interface EventStream {
  addEventListener(type: string, listener: EventListener): void;
  close(): void;
}

export type EventSourceFactory = (url: string) => EventStream;

type ServerEventListener = (event: ServerEvent) => void;

const listeners = new Set<ServerEventListener>();

/** Subscribe to every parsed server event (chat runs, messages, …) while the component is mounted. */
export function useServerEvents(listener: ServerEventListener) {
  const latest = useRef(listener);

  latest.current = listener;

  useEffect(() => {
    const forward: ServerEventListener = (event) => latest.current(event);

    listeners.add(forward);

    return () => {
      listeners.delete(forward);
    };
  }, []);
}

const createEventSource: EventSourceFactory = (url) => new EventSource(url);

export function useSSE(factory: EventSourceFactory = createEventSource) {
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();
  const lastVersion = useRef<number | undefined>(undefined);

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

      for (const listener of listeners) {
        listener(data);
      }

      // Optimistic task writes refresh the list themselves once the last one settles.
      if (data.type === "tasks" && client.isMutating({ mutationKey: ["tasks"] }) === 0)
        void client.invalidateQueries({ queryKey: ["tasks"] });

      // While the app is saving a cockpit file the save itself refreshes it when it settles.
      if (data.type === "cockpit" && client.isMutating({ mutationKey: ["cockpit-write"] }) === 0) {
        void client.invalidateQueries({ queryKey: ["cockpit"] });
      }

      if (data.type === "hello") {
        // The first hello of a stream only refreshes what was loaded before it opened; data fetched
        // alongside it is current. A later hello is a reconnect: anything may have changed meanwhile.
        const reconnect = greeted;
        const stale = (query: Query) => reconnect || query.state.dataUpdatedAt < openedAt;

        greeted = true;
        void client.invalidateQueries({ queryKey: ["cockpit"], predicate: stale });
        void client.invalidateQueries({ queryKey: ["tasks"], predicate: stale });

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

    for (const type of [
      "hello",
      "index",
      "sync",
      "run",
      "run-text",
      "run-tool",
      "message",
      "tasks",
      "threads",
      "cockpit",
    ]) {
      stream.addEventListener(type, receive);
    }

    return () => stream.close();
  }, [client, factory, isPrivate]);
}
