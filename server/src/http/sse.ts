import type { Context, Handler } from "hono";
import { streamSSE } from "hono/streaming";
import type { ServerEvent } from "@brain/shared";
import type { EventHub } from "../events/hub.ts";
import type { VaultIndex } from "../index/vault-index.ts";

/** For a request, a check that its session is still valid (signed out, idle or expired ends the stream). */
export type StreamGuard = (context: Context) => () => boolean;

export function eventsHandler(deps: {
  hub: EventHub;
  index: VaultIndex;
  streamGuard?: StreamGuard;
}): Handler {
  return (context) => {
    const includePrivate = context.req.query("private") === "1";
    const stillAllowed = deps.streamGuard?.(context) ?? (() => true);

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
        }

        enqueue(JSON.stringify(visible), visible.type);
      });

      const heartbeat = setInterval(() => enqueue(": heartbeat\n\n"), 25_000);

      const abort = () => {
        closed = true;
        unsubscribe();
        clearInterval(heartbeat);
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
