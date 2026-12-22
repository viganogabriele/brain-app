import { describe, expect, it } from "vite-plus/test";

import { formatCount, formatDay, relativeAge } from "../src/lib/format.ts";

describe("date and count formatting", () => {
  it("formats ages including partial months and years", () => {
    expect(relativeAge("2026-02", "2026-10-24")).toBe("8 months ago");
    expect(relativeAge("2024", "2026-10-24")).toBe("1 year ago");
    expect(relativeAge("2026-10-23", "2026-10-24")).toBe("1 day ago");
    expect(relativeAge("2026-09-25", "2026-10-24")).toBe("29 days ago");
    expect(relativeAge("2026-09-24", "2026-10-24")).toBe("1 month ago");
    expect(relativeAge("2026-10-24", "2026-10-24")).toBe("Today");
    expect(relativeAge("2026-10", "2026-10-24")).toBe("This month");
    expect(relativeAge("2026", "2026-10-24")).toBe("This year");
    expect(relativeAge("2026-10-25", "2026-10-24")).toBe("Tomorrow");
    expect(relativeAge("2026-11-03", "2026-10-24")).toBe("In 10 days");
    expect(relativeAge("invalid", "2026-10-24")).toBe("invalid");
    expect(relativeAge("2026-02-30", "2026-10-24")).toBe("2026-02-30");
  });

  it("formats day labels and preserves the precision of partial dates", () => {
    expect(formatDay("2026-10-24", "2026-10-24")).toBe("Today");
    expect(formatDay("2026-10-25", "2026-10-24")).toBe("Tomorrow");
    expect(formatDay("2026-10-24", "2026-10-20")).toBe("Sat 24 Oct");
    expect(formatDay("2026-02", "2026-10-24")).toBe("Feb 2026");
    expect(formatDay("2024", "2026-10-24")).toBe("2024");
    expect(formatDay("2026-02-30", "2026-10-24")).toBe("2026-02-30");
    expect(formatCount(1234)).toBe("1,234");
  });
});
