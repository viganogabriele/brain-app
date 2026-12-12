import { describe, expect, it } from "vite-plus/test";

import { accentHex, accentInk, contrastRatio, legibleAccent } from "../../src/lib/cockpit.tsx";

const GROUND = "#171a24";

describe("accent tokens", () => {
  it("computes WCAG contrast ratios", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1);
  });

  it("puts dark ink on the default accent, which white text fails", () => {
    const accent = accentHex("aurora");

    expect(contrastRatio(accent, "#ffffff")).toBeLessThan(4.5);
    expect(accentInk(accent)).toBe("#05060a");
    expect(contrastRatio(accent, accentInk(accent))).toBeGreaterThanOrEqual(4.5);
  });

  it("chooses the readable ink for every preset accent", () => {
    for (const name of [
      "aurora",
      "violet",
      "cyan",
      "lime",
      "mint",
      "amber",
      "coral",
      "rose",
      "ice",
    ]) {
      const accent = legibleAccent(accentHex(name));

      expect(contrastRatio(accent, accentInk(accent))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("lifts an accent too dark to read on the ground and keeps the ones that pass", () => {
    const navy = legibleAccent("#1e3a8a");

    expect(navy).not.toBe("#1e3a8a");
    expect(contrastRatio(navy, GROUND)).toBeGreaterThanOrEqual(4.5);
    expect(legibleAccent("#7c9cff")).toBe("#7c9cff");
  });
});
