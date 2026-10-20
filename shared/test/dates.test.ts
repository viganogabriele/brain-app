import { describe, expect, it } from "vite-plus/test";

import { addDays, daysBetween, firstDay, lastDay, parseVaultDate, todayIn } from "../src/dates.ts";

describe("parseVaultDate", () => {
  it("accepts year, month and day precision", () => {
    expect(parseVaultDate("2025")).toEqual({ text: "2025", year: 2025, month: null, day: null });
    expect(parseVaultDate("2025-06")?.month).toBe(6);
    expect(parseVaultDate("2024-02-29")?.day).toBe(29);
  });

  it("rejects anything else", () => {
    for (const text of [
      "",
      "YYYY-MM-DD",
      "2026-13",
      "2026-02-30",
      "2025-02-29",
      "26-01-01",
      "2026/01",
    ]) {
      expect(parseVaultDate(text)).toBeNull();
    }
  });
});

describe("date arithmetic", () => {
  it("covers the whole period of a partial date", () => {
    const month = parseVaultDate("2026-02");
    const year = parseVaultDate("2025");

    expect(month && [firstDay(month), lastDay(month)]).toEqual(["2026-02-01", "2026-02-28"]);
    expect(year && [firstDay(year), lastDay(year)]).toEqual(["2025-01-01", "2025-12-31"]);
  });

  it("counts and adds days", () => {
    expect(daysBetween("2026-10-20", "2026-11-03")).toBe(14);
    expect(daysBetween("2026-10-20", "2026-10-10")).toBe(-10);
    expect(addDays("2026-12-25", 13)).toBe("2027-01-07");
  });

  it("reads today in a timezone", () => {
    const instant = new Date("2026-10-20T23:30:00Z");

    expect(todayIn("UTC", instant)).toBe("2026-10-20");
    expect(todayIn("Europe/Rome", instant)).toBe("2026-10-21");
  });
});
