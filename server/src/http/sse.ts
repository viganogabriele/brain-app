import type { Handler } from "hono";
import { streamSSE } from "hono/streaming";
import type { ServerEvent } from "@brain/shared";
import type { EventHub } from "../events/hub.ts";
import type { VaultIndex } from "../index/vault-index.ts";

export function eventsHandler(deps: { hub: EventHub; index: VaultIndex }): Handler {
  return (context) => {
    const includePrivate = context.req.query("private") === "1";

    return streamSSE(context, async (stream) => {
      let finish: (() => void) | undefined;

      const stopped = new Promise<void>((resolve) => {
        finish = resolve;
      });

      let pending = stream
        .writeSSE({
          event: "hello",
          data: JSON.stringify({ type: "hello", version: deps.index.version }),
        })
        .catch(() => finish?.());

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

        pending = pending
          .then(() => stream.writeSSE({ event: visible.type, data: JSON.stringify(visible) }))
          .catch(() => finish?.());
      });

      const heartbeat = setInterval(() => {
        pending = pending
          .then(async () => {
            await stream.write(": heartbeat\n\n");
          })
          .catch(() => finish?.());
      }, 25_000);

      const abort = () => {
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
