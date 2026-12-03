import { describe, expect, it } from "vitest";
import { normaliseShares, TIER_SHARE_THRESHOLDS, tierFromShare } from "./tier";

describe("tierFromShare", () => {
  it("places the band boundaries per D-121 (lower bound inclusive)", () => {
    expect(tierFromShare(1)).toBe("slop");
    expect(tierFromShare(TIER_SHARE_THRESHOLDS.slopMin)).toBe("slop");
    expect(tierFromShare(TIER_SHARE_THRESHOLDS.slopMin - 1e-9)).toBe(
      "baseline",
    );
    expect(tierFromShare(TIER_SHARE_THRESHOLDS.baselineMin)).toBe("baseline");
    expect(tierFromShare(TIER_SHARE_THRESHOLDS.baselineMin - 1e-9)).toBe(
      "fine",
    );
    expect(tierFromShare(TIER_SHARE_THRESHOLDS.fineMin)).toBe("fine");
    expect(tierFromShare(TIER_SHARE_THRESHOLDS.fineMin - 1e-9)).toBe(
      "emergent",
    );
    expect(tierFromShare(TIER_SHARE_THRESHOLDS.emergentMin)).toBe("emergent");
    expect(tierFromShare(TIER_SHARE_THRESHOLDS.emergentMin - 1e-9)).toBe(
      "frontier",
    );
    expect(tierFromShare(0)).toBe("frontier");
  });

  it("reads mid-band shares as the D-121 examples", () => {
    // npm at 0.95 raw is slop once normalised dominance stays above 0.30.
    expect(tierFromShare(0.95)).toBe("slop");
    expect(tierFromShare(0.2)).toBe("baseline");
    expect(tierFromShare(0.1)).toBe("fine");
    expect(tierFromShare(0.02)).toBe("emergent");
    expect(tierFromShare(0.005)).toBe("frontier");
  });

  it("refuses shares outside 0 to 1 (failure path: unnormalised input)", () => {
    for (const bad of [-0.1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => tierFromShare(bad)).toThrow(RangeError);
    }
  });
});

describe("normaliseShares", () => {
  it("divides each share by the prompt's sum so the results sum to 1", () => {
    const out = normaliseShares([0.95, 0.9, 0.85, 0.8]);
    const sum = out.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 12);
    expect(out[0]).toBeCloseTo(0.95 / 3.5, 12);
    // The order and the ratios survive: the biggest raw share stays the biggest.
    expect(out).toEqual([...out].sort((a, b) => b - a));
  });

  it("leaves an already-normalised distribution unchanged", () => {
    const out = normaliseShares([0.5, 0.3, 0.2]);
    expect(out[0]).toBeCloseTo(0.5, 12);
    expect(out[1]).toBeCloseTo(0.3, 12);
    expect(out[2]).toBeCloseTo(0.2, 12);
  });

  it("refuses a sum of zero or less (failure path: nothing to divide by)", () => {
    expect(() => normaliseShares([0, 0, 0])).toThrow(RangeError);
    expect(() => normaliseShares([])).toThrow(RangeError);
    expect(() => normaliseShares([-1, 0.5])).toThrow(RangeError);
  });
});
