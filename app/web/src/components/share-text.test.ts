import { describe, expect, it } from "vitest";
import { buildShareText, tierGlyphs } from "./share-text";

const base = {
  epoch: 1,
  gainedB: 310,
  tiers: [
    "slop",
    "fine",
    "hall",
    "emergent",
    "baseline",
    "emergent",
    "frontier",
  ] as const,
  mascotLine: "stage 3 (large)",
  lossFrom: 2.31,
  lossTo: 1.05,
};

describe("share text", () => {
  it("builds the three lines with glyphs", () => {
    expect(buildShareText(base)).toBe(
      "HEBBEL #1  310B  ■ ▨ × ◆ □ ◆ ✚\nmascot: stage 3 (large)\nepoch 1 · loss 2.31 → 1.05",
    );
  });
  it("shows empty squares for missing or unknown tiers", () => {
    const g = tierGlyphs(["slop", null, "nope" as never]);
    expect(g).toEqual(["■", "·", "·", "·", "·", "·", "·"]);
  });
  it("survives bad numbers and multi-line mascot text", () => {
    const t = buildShareText({
      ...base,
      gainedB: Number.NaN,
      lossTo: Number.POSITIVE_INFINITY,
      mascotLine: "a\nb\u0007c",
    });
    expect(t).toContain("0B");
    expect(t).toContain("mascot: a b c");
    expect(t).toContain("→ –");
    expect(t.split("\n")).toHaveLength(3);
  });
});
