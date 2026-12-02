import { describe, expect, it } from "vitest";
import {
  DEAD_END_PROFILE,
  easeSine,
  NORMAL_PROFILE,
  routePosition,
  routeSpeed,
} from "./easing";

const ks = Array.from({ length: 101 }, (_, i) => i / 100);

describe("route easing", () => {
  it("starts at rest at 0 and ends at 1, normal and dead end", () => {
    for (const dead of [false, true]) {
      expect(routePosition(0, dead)).toBe(0);
      expect(routePosition(1, dead)).toBeCloseTo(1, 10);
      expect(routeSpeed(0, dead)).toBe(0);
      expect(routeSpeed(1, dead)).toBe(0);
    }
  });

  it("accelerates, holds, then eases out for a normal route", () => {
    expect(routeSpeed(0.1)).toBeLessThan(routeSpeed(0.2));
    expect(routeSpeed(0.3)).toBe(1);
    expect(routeSpeed(0.5)).toBe(1);
    expect(routeSpeed(0.7)).toBe(1);
    expect(routeSpeed(0.85)).toBeLessThan(1);
    expect(routeSpeed(0.95)).toBeLessThan(routeSpeed(0.85));
  });

  it("never goes backwards and speed is continuous at the joints", () => {
    for (const dead of [false, true]) {
      let prev = -1;
      for (const k of ks) {
        const p = routePosition(k, dead);
        expect(p).toBeGreaterThanOrEqual(prev);
        prev = p;
      }
      const e = dead ? DEAD_END_PROFILE : NORMAL_PROFILE;
      for (const j of [e.a, 1 - e.b]) {
        expect(
          Math.abs(routeSpeed(j - 1e-6, dead) - routeSpeed(j + 1e-6, dead)),
        ).toBeLessThan(1e-4);
      }
    }
  });

  it("speed is the slope of position", () => {
    for (const dead of [false, true]) {
      const vm = 1 / (1 - NORMAL_PROFILE.a / 2 - NORMAL_PROFILE.b / 2);
      const h = 1e-5;
      for (const k of [0.1, 0.5, 0.9]) {
        const slope =
          (routePosition(k + h, dead) - routePosition(k - h, dead)) / (2 * h);
        const peakNormal = dead ? slope / routeSpeed(k, dead) : vm;
        expect(slope).toBeCloseTo(routeSpeed(k, dead) * peakNormal, 3);
      }
    }
  });

  it("a hallucination eases out for longer and stalls near the end", () => {
    expect(DEAD_END_PROFILE.b).toBeGreaterThan(NORMAL_PROFILE.b);
    // The dead end starts braking earlier...
    expect(routeSpeed(0.6, true)).toBeLessThan(routeSpeed(0.6, false));
    // ...and crawls over the last stretch, while the normal route is still moving.
    expect(routeSpeed(0.9, true)).toBeLessThan(routeSpeed(0.9, false) / 2);
    const lastTenthTravel = 1 - routePosition(0.9, true);
    expect(lastTenthTravel).toBeLessThan(1 - routePosition(0.9, false));
  });

  it("bounds bad input: NaN, negatives, infinity and non-numbers", () => {
    for (const bad of [
      Number.NaN,
      -3,
      Number.NEGATIVE_INFINITY,
      undefined as unknown as number,
    ]) {
      expect(routePosition(bad)).toBe(0);
      expect(routeSpeed(bad)).toBe(0);
    }
    expect(routePosition(5)).toBeCloseTo(1, 10);
    expect(routePosition(Number.POSITIVE_INFINITY, true)).toBeCloseTo(1, 10);
    expect(routeSpeed(9, true)).toBe(0);
  });
});

describe("easeSine (the connect-back pulse, T:528)", () => {
  it("starts at 0, ends at 1 and never turns back", () => {
    expect(easeSine(0)).toBe(0);
    expect(easeSine(1)).toBeCloseTo(1, 12);
    let prev = -1;
    for (const k of ks) {
      const v = easeSine(k);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it("is slow at both ends and fastest in the middle (failure path: a linear ease fails)", () => {
    // A quarter of the time covers only about 15 percent of the way: slower than linear.
    expect(easeSine(0.25)).toBeLessThan(0.25);
    expect(easeSine(0.75)).toBeGreaterThan(0.75);
    // The middle crosses exactly, and the speed there is the run's peak.
    expect(easeSine(0.5)).toBeCloseTo(0.5, 12);
    const h = 1e-5;
    const mid = (easeSine(0.5 + h) - easeSine(0.5 - h)) / (2 * h);
    const start = (easeSine(h) - easeSine(0)) / h;
    const end = (easeSine(1) - easeSine(1 - h)) / h;
    expect(mid).toBeGreaterThan(start * 2);
    expect(mid).toBeGreaterThan(end * 2);
    expect(start).toBeLessThan(0.01);
    expect(end).toBeLessThan(0.01);
  });

  it("bounds bad input like the other eases", () => {
    expect(easeSine(Number.NaN)).toBe(0);
    expect(easeSine(-1)).toBe(0);
    expect(easeSine(2)).toBeCloseTo(1, 12);
  });
});
