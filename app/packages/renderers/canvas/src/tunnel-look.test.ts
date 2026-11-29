import { TIERS } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { arrivalMood, CHASE_FX, lookFor, TIER_FX } from "./tunnel-look";

const tiers = Object.keys(TIERS) as (keyof typeof TIERS)[];
const normal = { reducedMotion: false };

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

  it("drops shake and flare under reduced motion, and keeps the full shake for the chase scene", () => {
    for (const t of tiers) {
      const r = lookFor(t, { reducedMotion: true });
      expect(r.shake).toBe(0);
      expect(r.flare).toBe(0);
      // The chase scene reads the same look, so it shakes with the tier like the page does.
      expect(lookFor(t, normal).shake).toBe(TIER_FX[t].look.shake);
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

describe("chase FX table (D-068, the terminal page's FX values)", () => {
  // The page's FX table, value for value: [dur, tube, bright, fov, flare, shake, rails, gap,
  // sparks, roll, streaks]. dur and the shared look live in TIER_FX, the chase-only values in
  // CHASE_FX; together they are the row the page ships.
  const PAGE: Record<string, number[]> = {
    hall: [4300, 9, 0.85, 4, 0.25, 0.35, 4, 22, 10, 0.05, 40],
    slop: [5600, 6, 0.42, 0, 0, 0, 3, 30, 4, 0.025, 20],
    baseline: [4700, 9, 0.62, 4, 0, 0.12, 4, 25, 8, 0.04, 32],
    fine: [4000, 12, 0.82, 8, 0.3, 0.3, 6, 21, 12, 0.06, 46],
    emergent: [3300, 15, 1.0, 13, 0.65, 0.55, 6, 18, 18, 0.08, 62],
    frontier: [2700, 19, 1.25, 20, 1, 0.9, 8, 16, 28, 0.1, 80],
  };

  it("pins every tier's chase values value for value", () => {
    for (const t of tiers) {
      const want = PAGE[t];
      if (!want) throw new Error(`the page table has no row for ${t}`);
      const shared = TIER_FX[t];
      const fx = CHASE_FX[t];
      expect(shared.flightMs).toBe(want[0]);
      expect(fx.tube).toBe(want[1]);
      expect(shared.look.brightness).toBe(want[2]);
      expect(fx.fovPulse).toBe(want[3]);
      expect(shared.look.flare).toBe(want[4]);
      expect(shared.look.shake).toBe(want[5]);
      expect(fx.rails).toBe(want[6]);
      expect(fx.gap).toBe(want[7]);
      expect(fx.sparks).toBe(want[8]);
      expect(fx.roll).toBe(want[9]);
      expect(shared.look.streaks).toBe(want[10]);
    }
  });

  it("frontier is visibly bigger than slop in every pinned number", () => {
    const big = CHASE_FX.frontier;
    const small = CHASE_FX.slop;
    // Wider, brighter, flarier, shakier, more rails, more sparks, longer streaks, more roll
    // and a wider field of view; faster (a shorter flight) and denser rings (a smaller gap).
    expect(big.tube).toBeGreaterThan(small.tube);
    expect(big.rails).toBeGreaterThan(small.rails);
    expect(big.sparks).toBeGreaterThan(small.sparks);
    expect(big.roll).toBeGreaterThan(small.roll);
    expect(big.fovPulse).toBeGreaterThan(small.fovPulse);
    expect(big.gap).toBeLessThan(small.gap);
    expect(TIER_FX.frontier.flightMs).toBeLessThan(TIER_FX.slop.flightMs);
    expect(TIER_FX.frontier.look.brightness).toBeGreaterThan(
      TIER_FX.slop.look.brightness,
    );
    expect(TIER_FX.frontier.look.flare).toBeGreaterThan(
      TIER_FX.slop.look.flare,
    );
    expect(TIER_FX.frontier.look.shake).toBeGreaterThan(
      TIER_FX.slop.look.shake,
    );
    expect(TIER_FX.frontier.look.streaks).toBeGreaterThan(
      TIER_FX.slop.look.streaks,
    );
  });
});
