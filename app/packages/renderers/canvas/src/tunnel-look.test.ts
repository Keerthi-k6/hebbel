import { TIERS } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { arrivalMood, lookFor, TIER_FX } from "./tunnel-look";

const tiers = Object.keys(TIERS) as (keyof typeof TIERS)[];
const normal = { reducedMotion: false, camera: "first-person" as const };

describe("tunnel look table", () => {
  it("covers every tier with a bounded look", () => {
    for (const t of tiers) {
      const l = lookFor(t, normal);
      expect(l.stretch).toBeGreaterThanOrEqual(0);
      expect(l.stretch).toBeLessThanOrEqual(2);
      expect(l.brightness).toBeLessThanOrEqual(1.5);
      expect(l.flare).toBeLessThanOrEqual(1);
      expect(l.streaks).toBeLessThanOrEqual(96);
      for (const c of l.color) expect(c).toBeGreaterThanOrEqual(0);
      for (const c of l.color) expect(c).toBeLessThanOrEqual(1);
    }
  });

  it("grows brighter, faster and flarier with rarity", () => {
    const order = ["slop", "baseline", "fine", "emergent", "frontier"] as const;
    for (let i = 1; i < order.length; i++) {
      const a = order[i - 1] as (typeof order)[number];
      const b = order[i] as (typeof order)[number];
      expect(lookFor(b, normal).brightness).toBeGreaterThan(
        lookFor(a, normal).brightness,
      );
      expect(lookFor(b, normal).stretch).toBeGreaterThan(
        lookFor(a, normal).stretch,
      );
      expect(TIER_FX[b].flightMs).toBeLessThan(TIER_FX[a].flightMs);
    }
    expect(lookFor("frontier", normal).flare).toBeGreaterThan(
      lookFor("slop", normal).flare,
    );
  });

  it("drops shake and flare under reduced motion, and shake in the chase camera", () => {
    for (const t of tiers) {
      const r = lookFor(t, { reducedMotion: true, camera: "first-person" });
      expect(r.shake).toBe(0);
      expect(r.flare).toBe(0);
      expect(lookFor(t, { reducedMotion: false, camera: "chase" }).shake).toBe(
        0,
      );
    }
    expect(lookFor("frontier", normal).shake).toBeGreaterThan(0);
  });

  it("picks the mascot reaction from the tier, and dizzy for a dead end", () => {
    expect(arrivalMood("slop", true)).toBe("meh");
    expect(arrivalMood("baseline", true)).toBe("meh");
    expect(arrivalMood("fine", true)).toBe("happy");
    expect(arrivalMood("emergent", true)).toBe("happy");
    expect(arrivalMood("frontier", true)).toBe("smug");
    expect(arrivalMood("hall", false)).toBe("dizzy");
    expect(arrivalMood("fine", false)).toBe("dizzy");
  });
});
