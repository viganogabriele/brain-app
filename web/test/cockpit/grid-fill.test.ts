import { expect, it } from "vite-plus/test";

import { fillRows, type GridItem } from "../../src/components/cockpit/grid-fill.ts";

const item = (size: GridItem["size"], rows = 1): GridItem => ({ size, rows });
const wide = (...items: GridItem[]) => fillRows(items).map((fill) => fill.wide);

it("gives the columns a row leaves empty to its last widget", () => {
  expect(wide(item("m"), item("m"), item("l"))).toEqual([4, 8, 12]);
  expect(wide(item("s"), item("section"), item("xl"), item("m"))).toEqual([12, 12, 8, 4]);
});

it("does not stretch over a taller widget beside it", () => {
  expect(wide(item("l", 2), item("m"), item("m"))).toEqual([6, 6, 6]);
});

it("fills every breakpoint on its own", () => {
  expect(fillRows([item("s"), item("s"), item("s")])).toEqual([
    { wide: 3, mid: 4, narrow: 6 },
    { wide: 3, mid: 4, narrow: 6 },
    { wide: 6, mid: 4, narrow: 12 },
  ]);
});
