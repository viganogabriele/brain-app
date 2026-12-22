import type { Context, Handler } from "hono";
import { getCookie } from "hono/cookie";
import { streamSSE } from "hono/streaming";
import type { ServerEvent } from "@brain/shared";
import { SESSION_COOKIE } from "../auth/routes.ts";
import type { EventHub } from "../events/hub.ts";
import type { VaultIndex } from "../index/vault-index.ts";
import { visibleSyncStatus } from "../sync/status.ts";
import { clientAddress, clientNetwork } from "./client-ip.ts";
import { apiError } from "./errors.ts";

/** For a request, a check that its session is still valid (signed out, idle or expired ends the stream). */
export type StreamGuard = (context: Context) => () => boolean;

const DEFAULT_MAX_STREAMS_PER_CLIENT = 16;

export function eventsHandler(deps: {
  hub: EventHub;
  index: VaultIndex;
  streamGuard?: StreamGuard;
  trustProxy?: boolean;
  maxStreamsPerClient?: number;
}): Handler {
  const activeByClient = new Map<string, number>();
  const maxStreams = deps.maxStreamsPerClient ?? DEFAULT_MAX_STREAMS_PER_CLIENT;

  return (context) => {
    const includePrivate = context.req.query("private") === "1";
    const stillAllowed = deps.streamGuard?.(context) ?? (() => true);
    const session = getCookie(context, SESSION_COOKIE, "host");

    const clientKey = session
      ? `session:${session}`
      : `ip:${clientNetwork(clientAddress(context, deps.trustProxy ?? false))}`;

    const active = activeByClient.get(clientKey) ?? 0;

    if (active >= maxStreams) {
      return context.json(apiError("rate-limited", "Too many event streams"), 429);
    }

    activeByClient.set(clientKey, active + 1);
    let released = false;

    const release = () => {
      if (released) return;
      released = true;
      const next = (activeByClient.get(clientKey) ?? 1) - 1;

      if (next <= 0) activeByClient.delete(clientKey);
      else activeByClient.set(clientKey, next);
    };

    return streamSSE(context, async (stream) => {
      let finish: (() => void) | undefined;

      const stopped = new Promise<void>((resolve) => {
        finish = resolve;
      });

      let pending = Promise.resolve();
      let buffered = 0;
      let frames = 0;
      let closed = false;

      function enqueue(data: string, event?: string) {
        if (closed) return;

        // An open stream must not outlive its session: checked before every event and heartbeat.
        if (!stillAllowed()) {
          closed = true;
          stream.abort();
          finish?.();

          return;
        }

        const bytes = Buffer.byteLength(data);

        if (frames >= 256 || buffered + bytes > 1024 * 1024) {
          closed = true;
          stream.abort();
          finish?.();

          return;
        }

        buffered += bytes;
        frames++;
        pending = pending
          .then(async () => {
            if (!closed) {
              if (event) await stream.writeSSE({ event, data });
              else await stream.write(data);
            }
          })
          .catch(() => {
            closed = true;
            stream.abort();
            finish?.();
          })
          .finally(() => {
            buffered -= bytes;
            frames--;
          });
      }

      enqueue(JSON.stringify({ type: "hello", version: deps.index.version }), "hello");

      const unsubscribe = deps.hub.subscribe((event) => {
        let visible: ServerEvent = event;

        if (event.type === "index" && !includePrivate) {
          visible = {
            ...event,
            changed: event.changed.filter(
              (path) => !deps.hub.isPrivateChange(event, path, deps.index),
            ),
          };
        } else if (event.type === "sync" && !includePrivate) {
          visible = {
            ...event,
            sync: visibleSyncStatus(
              event.sync,
              (path) => deps.index.isPrivatePath(path),
              includePrivate,
            ),
          };
        }

        enqueue(JSON.stringify(visible), visible.type);
      });

      const heartbeat = setInterval(() => enqueue(": heartbeat\n\n"), 25_000);

      const abort = () => {
        closed = true;
        unsubscribe();
        clearInterval(heartbeat);
        release();
        finish?.();
      };

      stream.onAbort(abort);
      context.req.raw.signal.addEventListener("abort", abort, { once: true });

      if (context.req.raw.signal.aborted) abort();

      try {
        await stopped;
      } finally {
        abort();
        context.req.raw.signal.removeEventListener("abort", abort);
      }
    });
  };
}
