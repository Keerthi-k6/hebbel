import { describe, expect, it } from "vitest";
import { buildShareText, shareCharge, tierGlyphs } from "./share-text";

const tiers = [
  "slop",
  "fine",
  "hall",
  "emergent",
  "baseline",
  "emergent",
  "frontier",
] as const;

describe("share text", () => {
  it("builds the brief's block exactly: score, glyphs, charge", () => {
    expect(buildShareText({ score: 355, tiers })).toBe(
      "HEBBEL · 355 / 700\n■ ▨ × ◆ □ ◆ ✚\nPixel charge · 51%",
    );
  });
  it("shows empty squares for missing or unknown tiers", () => {
    const g = tierGlyphs(["slop", null, "nope" as never]);
    expect(g).toEqual(["■", "·", "·", "·", "·", "·", "·"]);
  });
  it("carries the three lines and nothing else (failure path: no answers, no prompt text)", () => {
    const text = buildShareText({ score: 355, tiers });
    expect(text.split("\n")).toHaveLength(3);
    // Only score and tiers are read: an answer planted on the input object stays out.
    const hostile = { score: 355, tiers, answer: "zzqq-secret-answer" };
    expect(buildShareText(hostile)).toBe(text);
    expect(text).not.toContain("zzqq-secret-answer");
    expect(text).not.toContain("Name a vector database");
  });
  it("survives bad numbers", () => {
    const t = buildShareText({ score: Number.NaN, tiers });
    expect(t).toContain("HEBBEL · 0 / 700");
    expect(t).toContain("Pixel charge · 0%");
    expect(t.split("\n")).toHaveLength(3);
  });
  it("clamps the charge to 0 and 100", () => {
    expect(shareCharge(0)).toBe(0);
    expect(shareCharge(355)).toBe(51);
    expect(shareCharge(700)).toBe(100);
    expect(shareCharge(9999)).toBe(100);
    expect(shareCharge(Number.NaN)).toBe(0);
  });
});
