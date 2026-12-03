import { describe, expect, it } from "vitest";
import { ContentError } from "./paths.ts";
import {
  deriveRarity,
  SHARE_DECIMALS,
  shareSlice,
  storedShares,
} from "./rarity.ts";

describe("storedShares", () => {
  it("rounds to SHARE_DECIMALS and keeps the sum at 1", () => {
    const out = storedShares([0.95 / 3.5, 0.9 / 3.5, 0.85 / 3.5, 0.8 / 3.5]);
    const sum = out.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 9);
    const factor = 10 ** SHARE_DECIMALS;
    for (const s of out) {
      // Binary floats cannot represent 0.2714 exactly, so compare at the
      // stored resolution instead of expecting an exact integer product.
      expect(s * factor).toBeCloseTo(Math.round(s * factor), 6);
    }
  });

  it("puts the rounding drift on the largest share", () => {
    // 1/3 three ways: two round down, the drift lands on the largest.
    const out = storedShares([1 / 3, 1 / 3, 1 / 3]);
    expect(out.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(Math.max(...out)).toBeCloseTo(0.3334, 4);
  });
});

describe("shareSlice", () => {
  it("snaps the slice back to the stored resolution, so a boundary share keeps its band", () => {
    // The stored shares sum to 1 in decimal, but the float sum can land a
    // hair above 1, which would tip 0.15 into the fine band and 0.05 into
    // emergent without the snap.
    const stored = [
      0.28, 0.15, 0.1, 0.08, 0.07, 0.06, 0.05, 0.05, 0.04, 0.04, 0.04, 0.04,
    ];
    const sum = stored.reduce((a, b) => a + b, 0);
    expect(sum).toBeGreaterThan(1);
    expect(shareSlice(0.15, sum)).toBe(0.15);
    expect(shareSlice(0.05, sum)).toBe(0.05);
    expect(shareSlice(0.28, sum)).toBe(0.28);
  });
});

describe("deriveRarity", () => {
  it("normalises drafted shares and derives the tier from the stored share", () => {
    const out = deriveRarity([
      { display: "npm", estShare: 0.95 },
      { display: "PyPI", estShare: 0.9 },
      { display: "Maven Central", estShare: 0.85 },
      { display: "RubyGems", estShare: 0.8 },
    ]);
    const sum = out.reduce((a, r) => a + r.estShare, 0);
    expect(sum).toBeCloseTo(1, 9);
    // The drafted tiers (if any) are never read: the top answer of an even
    // spread sits near 0.27, which is baseline, not the slop a drafter might
    // have guessed.
    expect(out[0]?.tier).toBe("baseline");
    expect(out[0]?.estShare).toBeCloseTo(0.2714, 4);
    expect(out.every((r) => r.tier === "baseline")).toBe(true);
  });

  it("spreads the tiers when the drafted shares span the bands", () => {
    // The raw shares already sum to 1, so normalisation leaves them alone.
    const out = deriveRarity([
      { display: "Big", estShare: 0.55 },
      { display: "Middle", estShare: 0.2 },
      { display: "Small", estShare: 0.1 },
      { display: "Smaller", estShare: 0.07 },
      { display: "Tiny", estShare: 0.05 },
      { display: "Rarer", estShare: 0.02 },
      { display: "Rarest", estShare: 0.01 },
    ]);
    expect(out.map((r) => r.tier)).toEqual([
      "slop",
      "baseline",
      "fine",
      "fine",
      "fine",
      "emergent",
      "emergent",
    ]);
  });

  it("ignores a drafted tier that disagrees with the share", () => {
    const out = deriveRarity([
      { display: "Common", tier: "frontier", estShare: 0.9 },
      { display: "Rare", tier: "slop", estShare: 0.1 },
    ]);
    expect(out[0]?.tier).toBe("slop");
    expect(out[1]?.tier).toBe("fine");
  });

  it("refuses an answer without a usable share (failure path)", () => {
    for (const bad of [undefined, "0.5", -1, 1.5, Number.NaN]) {
      expect(() =>
        deriveRarity([
          { display: "ok", estShare: 0.5 },
          { display: "bad", estShare: bad as never },
        ]),
      ).toThrow(ContentError);
    }
  });

  it("refuses shares that sum to nothing (failure path)", () => {
    expect(() =>
      deriveRarity([
        { display: "a", estShare: 0 },
        { display: "b", estShare: 0 },
      ]),
    ).toThrow(ContentError);
  });
});
