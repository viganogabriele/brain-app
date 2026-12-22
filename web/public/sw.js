// Service worker for the app shell only (SPEC §7): data under /api is always live and never touched here.
// Never touched either: /auth/* (sign-in), /share (the guests' page, not the app) and /mcp. Never cached: any
// answer that is not a plain 200 (401, redirects to the sign-in page, errors): a signed-out browser must
// never be served a stale signed-in shell.
const CACHE = "brain-shell-__BUILD_ID__";
const MAX_ASSETS = 128;
const SHELL = "/index.html";

function isShellAsset(url) {
  return url.pathname.startsWith("/assets/");
}

const OUTSIDE_APP = ["/api", "/auth", "/share", "/mcp"];

function isOutsideApp(url) {
  return OUTSIDE_APP.some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`));
}

function cacheable(response) {
  return (
    response.status === 200 &&
    !response.redirected &&
    response.type !== "opaque" &&
    response.type !== "opaqueredirect"
  );
}

function assetsIn(text, pattern) {
  return Array.from(text.matchAll(pattern), (match) => match[1]);
}

async function cacheShell() {
  const cache = await caches.open(CACHE);
  const page = await fetch(SHELL, { cache: "reload", redirect: "manual" });

  if (!cacheable(page)) throw new Error(`Shell unavailable: ${page.status}`);

  await cache.put(SHELL, page.clone());

  const files = assetsIn(await page.text(), /(?:src|href)="(\/assets\/[^"]+)"/g);

  for (const file of files) {
    const response = await fetch(file, { redirect: "manual" });

    if (!cacheable(response)) continue;

    await cache.put(file, response.clone());

    if (file.endsWith(".css"))
      for (const font of assetsIn(await response.text(), /url\(["']?(\/assets\/[^)"']+)["']?\)/g)) {
        if (await cache.match(font)) continue;

        const fontResponse = await fetch(font, { redirect: "manual" });

        if (cacheable(fontResponse)) await cache.put(font, fontResponse);
      }
  }
}

async function navigate(request) {
  const cache = await caches.open(CACHE);

  try {
    const response = await fetch(request);

    // Only the app's own HTML may become the offline page (not a manifest or a file opened in a tab).
    if (cacheable(response) && (response.headers.get("content-type") ?? "").includes("text/html"))
      await cache.put(SHELL, response.clone());

    return response;
  } catch (error) {
    const shell = await cache.match(SHELL);

    if (shell) return shell;

    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);

  if (cached) return cached;

  const response = await fetch(request);

  if (cacheable(response)) {
    await cache.put(request, response.clone());
    const entries = await cache.keys();

    for (const entry of entries.slice(0, Math.max(0, entries.length - MAX_ASSETS))) {
      if (new URL(entry.url).pathname !== SHELL) await cache.delete(entry);
    }
  }

  return response;
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin || isOutsideApp(url)) return;

  if (request.mode === "navigate") event.respondWith(navigate(request));
  else if (isShellAsset(url)) event.respondWith(cacheFirst(request));
});
