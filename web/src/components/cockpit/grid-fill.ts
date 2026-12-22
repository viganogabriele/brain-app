import type { WidgetSize } from "@brain/shared";

/**
 * Widens widgets so a dashboard row never ends in a hole: whatever columns the next widget did not fit
 * into go to the one before. The file keeps the sizes; only the view is stretched. The spans per
 * breakpoint mirror the `dash-cell` utility in `styles/cockpit.css`.
 */

export interface GridItem {
  size: WidgetSize | "section";
  /** Rows the widget covers. */
  rows: number;
}

export interface Fill {
  wide: number;
  mid: number;
  narrow: number;
}

const COLUMNS = 12;

const SPANS: Record<keyof Fill, Record<GridItem["size"], number>> = {
  wide: { s: 3, m: 4, l: 6, xl: 8, full: 12, section: 12 },
  mid: { s: 4, m: 6, l: 6, xl: 12, full: 12, section: 12 },
  narrow: { s: 6, m: 12, l: 12, xl: 12, full: 12, section: 12 },
};

/** The final spans of items placed as CSS grid auto-placement places them (in order, never back). */
function stretch(items: { span: number; rows: number }[]): number[] {
  const taken: boolean[][] = [];

  const free = (row: number, column: number, rows: number) =>
    Array.from({ length: rows }, (_, offset) => taken[row + offset]?.[column]).every(
      (cell) => !cell,
    );

  function take(row: number, column: number, rows: number) {
    for (let offset = 0; offset < rows; offset += 1) (taken[row + offset] ??= [])[column] = true;
  }

  let row = 0;
  let column = 0;

  const places = items.map((item) => {
    const fits = () =>
      column + item.span <= COLUMNS &&
      Array.from({ length: item.span }, (_, offset) => offset).every((offset) =>
        free(row, column + offset, item.rows),
      );

    while (!fits()) {
      column += 1;

      if (column + item.span > COLUMNS) {
        row += 1;
        column = 0;
      }
    }

    for (let offset = 0; offset < item.span; offset += 1) take(row, column + offset, item.rows);
    const place = { row, column };
    column += item.span;

    return place;
  });

  return items.map((item, index) => {
    const place = places[index] ?? { row: 0, column: 0 };
    let end = place.column + item.span;

    while (end < COLUMNS && free(place.row, end, item.rows)) {
      take(place.row, end, item.rows);
      end += 1;
    }

    return end - place.column;
  });
}

export function fillRows(items: GridItem[]): Fill[] {
  const at = (breakpoint: keyof Fill) =>
    stretch(items.map((item) => ({ span: SPANS[breakpoint][item.size], rows: item.rows })));

  const [wide, mid, narrow] = [at("wide"), at("mid"), at("narrow")];

  return items.map((_, index) => ({
    wide: wide[index] ?? COLUMNS,
    mid: mid[index] ?? COLUMNS,
    narrow: narrow[index] ?? COLUMNS,
  }));
}
