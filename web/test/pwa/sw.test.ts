// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { expect, it } from "vite-plus/test";

const SOURCE = readFileSync(join(import.meta.dirname, "..", "..", "public", "sw.js"), "utf8");
const ORIGIN = "https://brain.example.ts.net";

class FakeRequest {
  url: string;
  method: string;
  mode: string;

  constructor(url: string, method = "GET", mode = "cors") {
    this.url = url;
    this.method = method;
    this.mode = mode;
  }

  toString() {
    return this.url;
  }
}

interface FakeEvent {
  request?: FakeRequest;
  waitUntil?: (work: Promise<unknown>) => void;
  respondWith?: (work: Promise<Response>) => void;
}

type Listener = (event: FakeEvent) => void;

function key(input: string | FakeRequest): string {
  return new URL(String(input), ORIGIN).href;
}

class FakeCache {
  entries = new Map<string, Response>();

  async put(request: string | FakeRequest, response: Response) {
    this.entries.set(key(request), response);
  }

  async keys() {
    return [...this.entries.keys()].map((url) => new FakeRequest(url));
  }

  async delete(request: string | FakeRequest) {
    return this.entries.delete(key(request));
  }

  async match(request: string | FakeRequest) {
    return this.entries.get(key(request))?.clone();
  }
}

type Network = Partial<Record<string, () => Response>>;

function setup(network: Network, online = true) {
  const stores = new Map<string, FakeCache>();
  const listeners = new Map<string, Listener>();
  const fetched: string[] = [];

  const caches = {
    async open(name: string) {
      const existing = stores.get(name) ?? new FakeCache();
      stores.set(name, existing);

      return existing;
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  };

  const fetchFake = async (input: string | FakeRequest) => {
    const url = new URL(key(input));
    fetched.push(url.pathname);

    if (!online) throw new TypeError("offline");

    const make = network[url.pathname];

    return make ? make() : new Response("missing", { status: 404 });
  };

  const self = {
    location: { origin: ORIGIN },
    clients: { claim: async () => undefined },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
  };

  runInNewContext(SOURCE, { self, caches, fetch: fetchFake, URL, Promise, Array, Error });

  async function dispatch(type: string, event: FakeEvent): Promise<void> {
    const pending: Promise<unknown>[] = [];
    listeners.get(type)?.({
      ...event,
      waitUntil: (work) => pending.push(work),
      respondWith: (work) => pending.push(work),
    });
    await Promise.all(pending);
  }

  async function request(path: string, init: { method?: string; mode?: string } = {}) {
    const pending: Promise<Response>[] = [];
    listeners.get("fetch")?.({
      request: new FakeRequest(`${ORIGIN}${path}`, init.method, init.mode),
      respondWith: (work) => pending.push(work),
    });

    return pending[0] === undefined ? null : await pending[0];
  }

  return { stores, fetched, dispatch, request, listeners };
}

const html = () =>
  new Response(
    '<html><link rel="stylesheet" href="/assets/index-abc.css"><script type="module" src="/assets/index-abc.js"></script><div id="root"></div></html>',
    { headers: { "content-type": "text/html" } },
  );

const shell = {
  "/index.html": html,
  "/assets/index-abc.js": () => new Response("js"),
  "/assets/index-abc.css": () =>
    new Response("@font-face{src:url(/assets/inter-def.woff2) format('woff2')}"),
  "/assets/inter-def.woff2": () => new Response("font"),
} satisfies Network;

it("caches the shell, scripts, styles and fonts on install", async () => {
  const worker = setup(shell);
  await worker.dispatch("install", {});

  const cache = worker.stores.get("brain-shell-__BUILD_ID__");
  expect(
    [...(cache?.entries.keys() ?? [])].map((href) => new URL(href).pathname).toSorted(),
  ).toEqual([
    "/assets/index-abc.css",
    "/assets/index-abc.js",
    "/assets/inter-def.woff2",
    "/index.html",
  ]);
});

it("never intercepts /api, other methods or other origins", async () => {
  const worker = setup(shell);
  await worker.dispatch("install", {});
  worker.fetched.length = 0;

  expect(await worker.request("/api/meta")).toBeNull();
  expect(await worker.request("/api/events", { mode: "navigate" })).toBeNull();
  expect(await worker.request("/api")).toBeNull();
  expect(await worker.request("/chat", { method: "POST", mode: "navigate" })).toBeNull();
  expect(await worker.request("/manifest.webmanifest")).toBeNull();
  expect(worker.fetched).toEqual([]);

  const listener = worker.listeners.get("fetch");
  let intercepted = false;
  listener?.({
    request: new FakeRequest("https://elsewhere.example/assets/a.js"),
    respondWith: () => {
      intercepted = true;
    },
  });
  expect(intercepted).toBe(false);
});

it("never intercepts the sign-in routes", async () => {
  const worker = setup(shell);
  await worker.dispatch("install", {});

  expect(await worker.request("/auth/login", { mode: "navigate" })).toBeNull();
  expect(await worker.request("/auth/callback?code=x")).toBeNull();
});

it("never caches a 401, a redirect to sign in or an error as the shell", async () => {
  const signedOut = setup({
    ...shell,
    "/tasks": () => new Response("Unauthorized", { status: 401 }),
  });

  await signedOut.dispatch("install", {});
  const before = await signedOut.stores.get("brain-shell-__BUILD_ID__")?.match("/index.html");
  const response = await signedOut.request("/tasks", { mode: "navigate" });

  expect(response?.status).toBe(401);
  const after = await signedOut.stores.get("brain-shell-__BUILD_ID__")?.match("/index.html");
  expect(await after?.text()).toBe(await before?.text());

  const redirected = setup({
    ...shell,
    "/index.html": () => Response.redirect(`${ORIGIN}/auth/login`, 302),
  });

  await expect(redirected.dispatch("install", {})).rejects.toThrow("Shell unavailable");
});

it("keeps only HTML as the offline page", async () => {
  const worker = setup({
    ...shell,
    "/manifest.webmanifest": () =>
      new Response("{}", { headers: { "content-type": "application/manifest+json" } }),
  });

  await worker.dispatch("install", {});
  await worker.request("/manifest.webmanifest", { mode: "navigate" });

  const cached = await worker.stores.get("brain-shell-__BUILD_ID__")?.match("/index.html");
  expect(await cached?.text()).toContain('<div id="root">');
});

it("serves navigations network-first and refreshes the cached shell", async () => {
  const worker = setup({
    ...shell,
    "/chat": () => new Response("fresh", { headers: { "content-type": "text/html" } }),
  });

  await worker.dispatch("install", {});

  const response = await worker.request("/chat", { mode: "navigate" });
  expect(await response?.text()).toBe("fresh");

  const cached = await worker.stores.get("brain-shell-__BUILD_ID__")?.match("/index.html");
  expect(await cached?.text()).toBe("fresh");
});

it("falls back to the cached index.html when offline", async () => {
  const online = setup(shell);
  await online.dispatch("install", {});

  const offline = setup(shell, false);
  offline.stores.set(
    "brain-shell-__BUILD_ID__",
    online.stores.get("brain-shell-__BUILD_ID__") ?? new FakeCache(),
  );

  const response = await offline.request("/c/contacts", { mode: "navigate" });
  expect(await response?.text()).toContain('<div id="root">');
});

it("serves hashed assets cache-first", async () => {
  const worker = setup(shell);
  await worker.dispatch("install", {});
  worker.fetched.length = 0;

  expect(await (await worker.request("/assets/index-abc.js"))?.text()).toBe("js");
  expect(worker.fetched).toEqual([]);

  const extra = await worker.request("/assets/chunk-123.js");
  expect(extra?.status).toBe(404);
  expect(worker.fetched).toEqual(["/assets/chunk-123.js"]);
});

it("deletes old caches on activate", async () => {
  const worker = setup(shell);
  worker.stores.set("brain-shell-v0", new FakeCache());
  await worker.dispatch("install", {});
  await worker.dispatch("activate", {});

  expect([...worker.stores.keys()]).toEqual(["brain-shell-__BUILD_ID__"]);
});
