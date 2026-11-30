import { describe, expect, it } from "vitest";
import {
  fizzleTime,
  flickAt,
  makeTracePath,
  nodeTime,
  TRACE_FX,
  type TraceFx,
  tracePan,
  tracePos,
} from "./trace";
import { easeSine } from "./tunnel/easing";

/** The node schedule the reference gives, in ms from the pulse start (arrival-compare section 1). */
const SCHEDULE: Record<keyof typeof TRACE_FX, number[]> = {
  slop: [413, 610, 790, 987, 1400],
  baseline: [369, 545, 705, 881, 1250],
  fine: [339, 501, 649, 811, 1150],
  emergent: [310, 458, 592, 740, 1050],
  frontier: [295, 436, 564, 705, 1000],
  // The dead end has two segments of 320 ms: node 1 at 320, the fizzle at about 340.
  hall: [320],
};

const TIERS = Object.keys(TRACE_FX) as (keyof typeof TRACE_FX)[];

/** A path whose points are easy to tell apart. */
function samplePath(n: number) {
  return makeTracePath(
    Array.from({ length: n }, (_, i) => ({ x: i * 10, y: -i * 5, s: 1 + i })),
  );
}

describe("trace: the node schedule (D-086 step 3)", () => {
  it("matches the reference's times for every tier, from the formula and from the table", () => {
    for (const tier of TIERS) {
      const fx: TraceFx = TRACE_FX[tier];
      const segs = tier === "hall" ? 2 : 5;
      const want = SCHEDULE[tier];
      // Computed here from acos(1 - 2k/segs)/pi * segMs * segs, so the two must agree.
      const computed = want.map((_, i) =>
        Math.round(
          (Math.acos(1 - (2 * (i + 1)) / segs) / Math.PI) * fx.seg * segs,
        ),
      );
      expect(computed, tier).toEqual(want);
      for (const k of want.keys()) {
        expect(
          Math.round(nodeTime(k + 1, segs, fx.seg)),
          `${tier} node ${k + 1}`,
        ).toBe(want[k]);
      }
      expect(nodeTime(0, segs, fx.seg)).toBe(0);
      expect(nodeTime(segs, segs, fx.seg)).toBeCloseTo(fx.seg * segs, 6);
    }
  });

  it("a changed segMs breaks the parity (failure path)", () => {
    const fine = TRACE_FX.fine;
    if (!fine) throw new Error("the fine tier is missing from TRACE_FX");
    const fast = { ...fine, seg: fine.seg - 10 };
    const want = SCHEDULE.fine;
    if (!want) throw new Error("the fine schedule is missing");
    expect(Math.round(nodeTime(1, 5, fast.seg))).not.toBe(want[0]);
  });

  it("the dead end fizzles at about 340 ms, past 55 percent of its two segments", () => {
    const hall = TRACE_FX.hall;
    if (!hall) throw new Error("the hall tier is missing from TRACE_FX");
    expect(nodeTime(1, 2, hall.seg)).toBe(320);
    expect(Math.round(fizzleTime(2, hall.seg))).toBe(340);
    // The fizzle sits between the last announced node and the one that never plays.
    expect(fizzleTime(2, hall.seg)).toBeGreaterThan(nodeTime(1, 2, hall.seg));
    expect(fizzleTime(2, hall.seg)).toBeLessThan(nodeTime(2, 2, hall.seg));
  });
});

describe("trace: the pulse position", () => {
  it("at every node time the eased position sits on the node, within 0.001", () => {
    for (const tier of TIERS) {
      const fx = TRACE_FX[tier];
      const segs = tier === "hall" ? 2 : 5;
      for (let k = 1; k <= segs; k++) {
        const at = nodeTime(k, segs, fx.seg);
        const t = segs * easeSine(at / (fx.seg * segs));
        expect(t, `${tier} node ${k}`).toBeCloseTo(k, 3);
      }
    }
  });

  it("runs the path in order, resting on the ends", () => {
    const path = samplePath(4);
    expect(tracePos(path, 0)).toEqual(path.points[0]);
    expect(tracePos(path, path.segs)).toEqual(path.points[3]);
    const mid = tracePos(path, 1.5);
    expect(mid.x).toBeCloseTo(15, 12);
    expect(mid.y).toBeCloseTo(-7.5, 12);
    expect(mid.s).toBeCloseTo(2.5, 12);
    // Past either end it rests on the end point.
    expect(tracePos(path, -2)).toEqual(path.points[0]);
    expect(tracePos(path, 99)).toEqual(path.points[3]);
  });

  it("is slow at the start and the end and fastest in the middle", () => {
    const fine = TRACE_FX.fine;
    if (!fine) throw new Error("the fine tier is missing from TRACE_FX");
    const segs = 5;
    const segMs = fine.seg;
    const posAt = (ms: number) => segs * easeSine(ms / (segMs * segs));
    const h = 1e-4;
    const speed = (ms: number) => (posAt(ms + h) - posAt(ms - h)) / (2 * h);
    const start = speed(h);
    const mid = speed((segMs * segs) / 2);
    const end = speed(segMs * segs - h);
    expect(start).toBeLessThan(mid / 4);
    expect(end).toBeLessThan(mid / 4);
  });
});

describe("trace: path, pan and flicker", () => {
  it("counts points and segments, and refuses a path too short (failure path)", () => {
    const path = samplePath(6);
    expect(path.count).toBe(6);
    expect(path.segs).toBe(5);
    expect(() => makeTracePath([{ x: 0, y: 0, s: 1 }])).toThrow(RangeError);
  });

  it("pans from the screen x, clamped to -1 to 1, and 0 with no width", () => {
    expect(tracePan(0, 800)).toBe(-1);
    expect(tracePan(400, 800)).toBe(0);
    expect(tracePan(800, 800)).toBe(1);
    expect(tracePan(1000, 800)).toBe(1);
    expect(tracePan(-10, 800)).toBe(-1);
    expect(tracePan(200, 0)).toBe(0);
  });

  it("flickers only the dead end, and never below the floor or above 1", () => {
    expect(flickAt(0, 3, 12345)).toBe(1);
    for (let ms = 0; ms < 3000; ms += 17) {
      const v = flickAt(0.8, 3, ms);
      expect(v).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThan(1 - 0.8 * 0.6 - 1e-9);
    }
    // The flicker really dips: over three seconds it leaves 1 often enough to read.
    const dips = Array.from({ length: 176 }, (_, i) =>
      flickAt(0.8, 3, i * 17),
    ).filter((v) => v < 0.99).length;
    expect(dips).toBeGreaterThan(50);
  });
});
