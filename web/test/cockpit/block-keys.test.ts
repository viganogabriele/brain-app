import type { DashboardBlock, WidgetBlock } from "@brain/shared";
import { describe, expect, it } from "vite-plus/test";

import { reconcileKeys, type KeyedBlock } from "../../src/components/cockpit/block-keys.ts";

function widget(type: string, title: string | null = null, options = {}): WidgetBlock {
  return {
    kind: "widget",
    id: "b0",
    type,
    title,
    size: "m",
    height: 1,
    options,
    error: null,
    raw: "",
  };
}

function counter() {
  let n = 0;

  return () => {
    n += 1;

    return `k${n}`;
  };
}

const keysOf = (list: KeyedBlock[]) => list.map((entry) => entry.key);

describe("dashboard block keys", () => {
  it("keeps the second of two identical widgets' key when the first is removed", () => {
    const next = counter();
    const first = widget("clock");
    const second = widget("clock");
    const initial = reconcileKeys([], [first, second], next);

    expect(keysOf(initial)).toEqual(["k1", "k2"]);
    expect(keysOf(reconcileKeys(initial, [second], next))).toEqual(["k2"]);
  });

  it("moves keys with blocks when they are reordered", () => {
    const next = counter();
    const blocks: DashboardBlock[] = [widget("tasks"), widget("agenda"), widget("clock")];
    const initial = reconcileKeys([], blocks, next);
    const moved = [blocks[2], blocks[0], blocks[1]].flatMap((block) => (block ? [block] : []));

    expect(keysOf(reconcileKeys(initial, moved, next))).toEqual(["k3", "k1", "k2"]);
  });

  it("keeps a key across an option change, a title edit and a reload from the file", () => {
    const next = counter();
    const initial = reconcileKeys([], [widget("habits", "Daily"), widget("tasks")], next);

    const ticked = reconcileKeys(
      initial,
      [widget("habits", "Daily", { log: 1 }), widget("tasks")],
      next,
    );

    expect(keysOf(ticked)).toEqual(["k1", "k2"]);

    const renamed = reconcileKeys(ticked, [widget("habits", "Mornings"), widget("tasks")], next);

    expect(keysOf(renamed)).toEqual(["k1", "k2"]);
  });

  it("gives a duplicate a new key", () => {
    const next = counter();
    const block = widget("note");
    const initial = reconcileKeys([], [block], next);

    expect(keysOf(reconcileKeys(initial, [block, { ...block }], next))).toEqual(["k1", "k2"]);
  });
});
