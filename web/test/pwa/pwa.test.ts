import { expect, it } from "vite-plus/test";
import { registerServiceWorker } from "../../src/lib/pwa.ts";

function recorder(fail = false) {
  const calls: string[] = [];

  const container = {
    register: async (url: string) => {
      calls.push(url);

      if (fail) throw new Error("denied");

      return { scope: "/" };
    },
  };

  return { calls, container };
}

it("registers /sw.js when enabled", async () => {
  const { calls, container } = recorder();

  expect(await registerServiceWorker(true, container)).toBe(true);
  expect(calls).toEqual(["/sw.js"]);
});

it("does nothing outside production or without service worker support", async () => {
  const { calls, container } = recorder();

  expect(await registerServiceWorker(false, container)).toBe(false);
  expect(await registerServiceWorker(true, undefined)).toBe(false);
  expect(calls).toEqual([]);
});

it("reports a failed registration without throwing", async () => {
  expect(await registerServiceWorker(true, recorder(true).container)).toBe(false);
});
