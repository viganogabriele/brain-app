import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { expect, it } from "vite-plus/test";

const SOURCE = readFileSync(join(import.meta.dirname, "../../../web/public/sw.js"), "utf8");
const ORIGIN = "https://brain.test";

interface FetchEventLike {
  request: { url: string; method: string; mode: string };
  respondWith: () => void;
}

it("leaves the guest page and the other routes outside the app to the network", () => {
  const listeners = new Map<string, (event: FetchEventLike) => void>();

  runInNewContext(SOURCE, {
    URL,
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type: string, listener: (event: FetchEventLike) => void) =>
        listeners.set(type, listener),
    },
    // Never settles: this test is about which requests the worker takes, not what it answers.
    caches: { open: () => new Promise(() => {}) },
  });

  const takes = (path: string) => {
    let taken = false;
    listeners.get("fetch")?.({
      request: { url: `${ORIGIN}${path}`, method: "GET", mode: "navigate" },
      respondWith: () => {
        taken = true;
      },
    });

    return taken;
  };

  // A guest page taken as a navigation would replace the owner's offline app shell.
  for (const path of ["/share", "/share/app.js", "/mcp", "/auth/login", "/api/meta"])
    expect(takes(path), path).toBe(false);

  for (const path of ["/", "/tasks", "/c/shared", "/shared"]) expect(takes(path), path).toBe(true);
});
