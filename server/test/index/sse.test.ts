import { readFile, unlink, writeFile } from "node:fs/promises";
import { Server } from "node:http";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { ServerEventSchema } from "@brain/shared";
import type { ServerEvent } from "@brain/shared";
import { Hono } from "hono";
import { expect, it, vi } from "vite-plus/test";
import { EventHub, publishIndexChanges } from "../../src/events/hub.ts";
import { eventsHandler } from "../../src/http/sse.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

type Requester = (url: string, options: { signal: AbortSignal }) => Promise<Response>;

class TrackingHub extends EventHub {
  readonly subscribers = new Set<(event: ServerEvent) => void>();
  override subscribe(listener: (event: ServerEvent) => void) {
    this.subscribers.add(listener);
    const unsubscribe = super.subscribe(listener);

    return () => {
      this.subscribers.delete(listener);
      unsubscribe();
    };
  }
}

async function connect(url: string, signal: AbortSignal, request: Requester = fetch) {
  const response = await request(url, { signal });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body?.getReader();

  if (!reader) throw new Error("Missing SSE body");
  const decoder = new TextDecoder();
  let buffer = "";

  return {
    async next() {
      while (true) {
        const boundary = buffer.indexOf("\n\n");

        if (boundary >= 0) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event = /^event: (.+)$/m.exec(frame)?.[1];
          const data = /^data: (.+)$/m.exec(frame)?.[1];

          if (!data) continue;
          const parsed = ServerEventSchema.parse(JSON.parse(data));
          expect(event).toBe(parsed.type);

          return parsed;
        }

        const chunk = await reader.read();

        if (chunk.done) throw new Error("Unexpected SSE end");
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    },
  };
}

async function exerciseStream(root: string, index: VaultIndex, base: string, request: Requester) {
  const publicAbort = new AbortController();
  const privateAbort = new AbortController();
  const deadline = AbortSignal.timeout(5000);

  try {
    const publicStream = await connect(
      base,
      AbortSignal.any([publicAbort.signal, deadline]),
      request,
    );

    const privateStream = await connect(
      base + "?private=1",
      AbortSignal.any([privateAbort.signal, deadline]),
      request,
    );

    expect(await publicStream.next()).toEqual({ type: "hello", version: index.version });
    expect(await privateStream.next()).toEqual({ type: "hello", version: index.version });

    for (const path of ["notes/scratch.md", "contacts/jonas-weber.md"]) {
      const text = await readFile(join(root, path), "utf8");
      await writeFile(join(root, path), text + "\nChanged.\n");
    }

    await index.reload(["notes/scratch.md", "contacts/jonas-weber.md"]);
    expect(await publicStream.next()).toEqual({
      type: "index",
      version: index.version,
      changed: ["notes/scratch.md"],
    });
    expect(await privateStream.next()).toEqual({
      type: "index",
      version: index.version,
      changed: ["contacts/jonas-weber.md", "notes/scratch.md"],
    });
    await unlink(join(root, "contacts/jonas-weber.md"));
    await index.reload(["contacts/jonas-weber.md"]);
    expect(await publicStream.next()).toEqual({
      type: "index",
      version: index.version,
      changed: [],
    });
    expect(await privateStream.next()).toEqual({
      type: "index",
      version: index.version,
      changed: ["contacts/jonas-weber.md"],
    });
    const text = await readFile(join(root, "contacts/marta-quiroga.md"), "utf8");
    await writeFile(
      join(root, "contacts/marta-quiroga.md"),
      text.replace("private: false", "private: true"),
    );
    await index.reload(["contacts/marta-quiroga.md"]);
    await writeFile(join(root, "contacts/marta-quiroga.md"), text);
    await index.reload(["contacts/marta-quiroga.md"]);

    for (let number = 0; number < 2; number += 1) {
      expect(await publicStream.next()).toMatchObject({ type: "index", changed: [] });
      expect(await privateStream.next()).toMatchObject({
        type: "index",
        changed: ["contacts/marta-quiroga.md"],
      });
    }
  } finally {
    publicAbort.abort();
    privateAbort.abort();
  }
}

it("sends hello first and privacy-filtered changes over a real port", async () => {
  const { root, cleanup } = await copyExampleVault();

  const index = await VaultIndex.open(root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  const hub = new EventHub();
  const unsubscribe = publishIndexChanges(index, hub);
  const app = new Hono();
  app.get("/api/events", eventsHandler({ hub, index }));
  let port = 0;

  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, (info) => {
    port = info.port;
  });

  try {
    if (!server.listening)
      await new Promise<void>((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
      });
    await exerciseStream(root, index, `http://127.0.0.1:${port}/api/events`, fetch);
  } finally {
    unsubscribe();
    index.close();

    if (server.listening)
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });

        if (server instanceof Server) server.closeAllConnections();
      });
    await cleanup();
  }
});

it("delivers and filters in-process streams, including deletions and privacy transitions", async () => {
  const { root, cleanup } = await copyExampleVault();

  const index = await VaultIndex.open(root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  const hub = new EventHub();
  const unsubscribe = publishIndexChanges(index, hub);
  const app = new Hono();
  app.get("/api/events", eventsHandler({ hub, index }));

  try {
    await exerciseStream(root, index, "http://localhost/api/events", async (url, options) =>
      app.request(url, options),
    );
  } finally {
    unsubscribe();
    index.close();
    await cleanup();
  }
});

it("unsubscribes listeners and the index publisher", async () => {
  const { root, cleanup } = await copyExampleVault();

  const index = await VaultIndex.open(root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  try {
    const hub = new EventHub();
    const received: number[] = [];

    const unsubscribe = hub.subscribe((event) => {
      if (event.type === "index") received.push(event.version);
    });

    const stop = publishIndexChanges(index, hub);
    await writeFile(join(root, "notes/new.md"), "# New\n");
    await index.reload(["notes/new.md"]);
    expect(received).toEqual([index.version]);
    stop();
    await writeFile(join(root, "notes/new.md"), "# Changed\n");
    await index.reload(["notes/new.md"]);
    expect(received).toHaveLength(1);
    unsubscribe();
    hub.publish({ type: "index", version: 999, changed: [] });
    expect(received).toHaveLength(1);
  } finally {
    index.close();
    await cleanup();
  }
});

it("sends comment heartbeats every 25 seconds and unsubscribes on abort", async () => {
  const { root, cleanup } = await copyExampleVault();

  const index = await VaultIndex.open(root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  const hub = new TrackingHub();
  const app = new Hono();
  app.get("/api/events", eventsHandler({ hub, index }));
  const controller = new AbortController();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });

  try {
    const response = await app.request("http://localhost/api/events", {
      signal: controller.signal,
    });

    const reader = response.body?.getReader();

    if (!reader) throw new Error("Missing SSE body");
    const decoder = new TextDecoder();
    expect(decoder.decode((await reader.read()).value)).toContain("event: hello");
    expect(hub.subscribers.size).toBe(1);
    const next = reader.read();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(decoder.decode((await next).value)).toBe(": heartbeat\n\n");
    controller.abort();
    expect(hub.subscribers.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect((await reader.read()).done).toBe(true);
  } finally {
    controller.abort();
    vi.useRealTimers();
    index.close();
    await cleanup();
  }
});

it("disconnects a client when its event backlog exceeds the bound", async () => {
  const vault = await copyExampleVault();

  const index = await VaultIndex.open(vault.root, {
    timezone: "UTC",
    checkRunner: { run: async () => [] },
  });

  const hub = new TrackingHub();
  const app = new Hono();
  app.get("/api/events", eventsHandler({ hub, index }));
  const controller = new AbortController();
  const response = await app.request("/api/events", { signal: controller.signal });
  const reader = response.body?.getReader();

  try {
    await reader?.read();
    expect(hub.subscribers.size).toBe(1);

    for (let count = 0; count < 300; count++) hub.publish({ type: "tasks" });
    await expect.poll(() => hub.subscribers.size).toBe(0);
  } finally {
    controller.abort();
    await reader?.cancel();
    index.close();
    await vault.cleanup();
  }
});

it("counts the streams of a whole IPv6 network together", async () => {
  const { root, cleanup } = await copyExampleVault();
  const index = await VaultIndex.open(root, { timezone: "UTC" });
  const app = new Hono();
  const abort = new AbortController();

  app.get(
    "/events",
    eventsHandler({ hub: new EventHub(), index, trustProxy: true, maxStreamsPerClient: 1 }),
  );

  const open = async (address: string) =>
    (
      await app.request("/events", {
        headers: { "X-Forwarded-For": address },
        signal: abort.signal,
      })
    ).status;

  try {
    expect(await open("2001:db8:1:2::1")).toBe(200);
    expect(await open("2001:db8:1:2::2")).toBe(429);
    expect(await open("2001:db8:1:3::1")).toBe(200);
  } finally {
    abort.abort();
    index.close();
    await cleanup();
  }
});
