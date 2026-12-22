import { expect, it } from "vite-plus/test";

import { Pace } from "../../src/components/graph/pace.ts";

/** Draws `count` frames that each take `cost`, `every` milliseconds apart, idling in between. */
function play(pace: Pace, count: number, cost: number, every = cost) {
  for (let i = 0; i < count; i++) {
    const now = 10_000 + i * every;
    pace.tick(now, true);

    if (every > cost) pace.tick(now + cost, false);
  }
}

it("stays sharp when events are sparse but every frame is quick", () => {
  for (const every of [33, 50, 100, 400]) {
    const pace = new Pace(false);
    play(pace, 90, 16.7, every);
    expect(pace.draft).toBe(false);
  }
});

it("stays sharp on a display capped at 30 Hz and after a lone hiccup", () => {
  const pace = new Pace(false);
  play(pace, 90, 33.4);
  pace.tick(20_000, true);
  pace.tick(20_300, true);
  pace.tick(20_317, true);
  expect(pace.draft).toBe(false);
});

it("drafts through sustained slow frames until movement rests", () => {
  const pace = new Pace(false);
  play(pace, 9, 60);
  expect(pace.draft).toBe(true);
  pace.rest();
  expect(pace.draft).toBe(false);
});

it("ignores the time spent in a hidden tab", () => {
  const pace = new Pace(true);
  pace.tick(0, true);
  pace.pause();
  pace.tick(500, true);
  expect(pace.draft).toBe(false);
});

it("recognises an overloaded GPU behind quick frames, but not a lone hitch", () => {
  const pace = new Pace(false);
  let now = 0;

  const run = (...costs: number[]) => {
    for (const cost of costs) pace.tick((now += cost), true);
  };

  run(17, 17, 17, 17, 300, 17, 17, 17, 17);
  expect(pace.draft).toBe(false);
  run(250);
  expect(pace.draft).toBe(true);
});

it("recognises slow frames between sparse events", () => {
  const pace = new Pace(false);
  play(pace, 9, 60, 150);
  expect(pace.draft).toBe(true);
});
