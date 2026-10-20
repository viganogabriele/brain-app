import { ServerEventSchema, type Meta } from "@brain/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { usePrivateMode } from "./private-mode.tsx";
import { queryKeys } from "./queries.ts";

export interface EventStream {
  addEventListener(type: string, listener: EventListener): void;
  close(): void;
}

export type EventSourceFactory = (url: string) => EventStream;

const createEventSource: EventSourceFactory = (url) => new EventSource(url);

export function useSSE(factory: EventSourceFactory = createEventSource) {
  const client = useQueryClient();
  const { isPrivate } = usePrivateMode();
  const lastVersion = useRef<number | undefined>(undefined);

  useEffect(() => {
    const stream = factory(`/api/events${isPrivate ? "?private=1" : ""}`);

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

      if (data.type === "hello") {
        const previous =
          lastVersion.current ?? client.getQueryData<Meta>(queryKeys.meta(isPrivate))?.version;

        lastVersion.current = data.version;

        if (previous !== data.version) {
          void client.invalidateQueries();
        }
      } else if (data.type === "index") {
        lastVersion.current = data.version;
        void client.invalidateQueries();
      } else if (data.type === "sync") {
        client.setQueryData<Meta>(queryKeys.meta(isPrivate), (meta) =>
          meta ? { ...meta, sync: data.sync } : undefined,
        );
      }
    };

    for (const type of ["hello", "index", "sync", "run", "run-text", "run-tool", "message"]) {
      stream.addEventListener(type, receive);
    }

    return () => stream.close();
  }, [client, factory, isPrivate]);
}
