import { expect, it } from "vite-plus/test";

import { RateLimiter } from "../../src/auth/rate-limit.ts";

it("counts per key and starts again when the window ends", () => {
  const clock = { now: 0 };
  const limiter = new RateLimiter(2, 1000, () => clock.now);

  expect([limiter.take("a"), limiter.take("a"), limiter.take("a")]).toEqual([true, true, false]);
  expect(limiter.take("b", 3)).toBe(false);

  clock.now = 1000;
  expect(limiter.take("a")).toBe(true);
});

it("counts a whole IPv6 /64 as one client", () => {
  const limiter = new RateLimiter(1, 1000, () => 0);

  expect(limiter.take("2001:db8:1:2::1")).toBe(true);
  expect(limiter.take("2001:0db8:0001:0002:ffff:0:0:9")).toBe(false);
  expect(limiter.take("2001:db8:1:3::1")).toBe(true);
});

it("keeps a bounded number of keys, whatever is sent", () => {
  const clock = { now: 0 };
  const limiter = new RateLimiter(1, 1000, () => clock.now);

  for (let key = 0; key < 25_000; key += 1) limiter.take(`flood-${key}`);
  expect(limiter.size).toBe(10_000);

  // The latest keys are still held to their limit, and a newcomer is not locked out.
  expect(limiter.take("flood-24999")).toBe(false);
  expect(limiter.take("owner")).toBe(true);
  expect(limiter.take("owner")).toBe(false);

  clock.now = 1000;
  limiter.take("later");
  expect(limiter.size).toBe(1);
});

it("drops finished windows even after an older key started a new one", () => {
  const clock = { now: 0 };
  const limiter = new RateLimiter(1, 1000, () => clock.now);

  limiter.take("a");
  clock.now = 500;
  limiter.take("b");
  clock.now = 1000;
  limiter.take("a");
  clock.now = 1500;
  limiter.take("c");

  expect(limiter.size).toBe(2);
  expect(limiter.take("a")).toBe(false);
});
