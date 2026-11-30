import { describe, expect, it } from "vitest";
import { mascotDrawCells, mascotPose } from "../mascot";
import { TIER_FX } from "../tunnel-look";
import {
  arrivalNumbers,
  createArrivalFx,
  DEAD_END_RGB,
  deadEndNumbers,
  feedGlowAlpha,
  feedLevel,
  flashAlpha,
  glowLevel,
} from "./arrival-fx";
import { billboardCell } from "./chase-scene";

/**
 * The arrival effects at time zero, pinned to the terminal page (D-086 step 2). One frame is
 * 16 ms in every loop below; every offset is ms from the frame that starts the effects.
 */

/** The page's settle (T:1631), copied here so the hop curve is checked against the formula. */
const settle = (m: number, amp: number, freq: number, damp: number): number =>
  m < 0 ? 0 : amp * Math.exp(-damp * m) * Math.sin(m * freq);

/** The tier index the reference gives each tier (T:610-615), with its look brightness. */
const TIERS: { name: string; idx: number; bright: number }[] = [
  { name: "slop", idx: 1, bright: TIER_FX.slop.look.brightness },
  { name: "baseline", idx: 2, bright: TIER_FX.baseline.look.brightness },
  { name: "fine", idx: 3, bright: TIER_FX.fine.look.brightness },
  { name: "emergent", idx: 4, bright: TIER_FX.emergent.look.brightness },
  { name: "frontier", idx: 5, bright: TIER_FX.frontier.look.brightness },
];

describe("the arrival parity table (T:610-626, T:2527-2530)", () => {
  it("gives every tier the reference burst count, speed, flash, ring and radius", () => {
    // The page's FX.sparks per tier (T:619-626).
    const sparks = [4, 8, 12, 18, 28];
    TIERS.forEach((t, i) => {
      const n = arrivalNumbers(t.idx, t.bright, false);
      // Burst 1: 18 + fx.sparks (T:2528).
      expect(n.burst1, `${t.name} burst1`).toBe(18 + (sparks[i] ?? Number.NaN));
      // Speed 1.6 + bright*1.6 (T:2528): slop 2.3, fine 2.9, frontier 3.6 rounded.
      expect(n.speed1, `${t.name} speed1`).toBeCloseTo(
        1.6 + t.bright * 1.6,
        10,
      );
      // Size 2.6, life 1300 ms (T:2528).
      expect(n.size1).toBe(2.6);
      expect(n.life1).toBe(1300);
      // Burst 2: 12 green, speed 1.4, size 3, life 1100 (T:2529).
      expect(n.burst2).toBe(12);
      expect(n.speed2).toBe(1.4);
      expect(n.size2).toBe(3);
      expect(n.life2).toBe(1100);
      // Flash .45 + .3*min(1, bright) (T:2527): slop .58, baseline .64, fine .70,
      // emergent .75, frontier .75 as the doc rounds them.
      expect(n.flash, `${t.name} flash`).toBeCloseTo(
        0.45 + 0.3 * Math.min(1, t.bright),
        10,
      );
      // The ring only from the fine tier up (T:2530), 60*U, 90*U for frontier.
      expect(n.ring, `${t.name} ring`).toBe(t.idx >= 3);
      expect(n.ringRadius, `${t.name} ring radius`).toBe(
        t.idx === 5 ? 90 : t.idx >= 3 ? 60 : 0,
      );
    });
    // Spot checks against the doc's rounded values.
    expect(arrivalNumbers(1, 0.42, false).flash).toBeCloseTo(0.576, 10);
    expect(arrivalNumbers(3, 0.82, false).speed1).toBeCloseTo(2.912, 10);
    expect(arrivalNumbers(5, 1.25, false).speed1).toBeCloseTo(3.6, 10);
  });

  it("covers all five tiers with distinct bursts, so a lost tier fails (failure path)", () => {
    const bursts = TIERS.map(
      (t) => arrivalNumbers(t.idx, t.bright, false).burst1,
    );
    expect(bursts).toEqual([22, 26, 30, 36, 46]);
    expect(new Set(bursts).size).toBe(5);
    // A tier index outside the table degrades to the base burst, never a crash.
    expect(arrivalNumbers(9, 1, false).burst1).toBe(18);
  });

  it("halves the bursts on the low quality (T:2528-2529)", () => {
    expect(arrivalNumbers(3, 0.82, true).burst1).toBe(12);
    expect(arrivalNumbers(3, 0.82, true).burst2).toBe(6);
  });
});

describe("the arrival hop (T:1633-1667)", () => {
  const POP = 1000;
  /** The pose the formula gives at `offset` ms after the pop, for the meh arrival. */
  const want = (offset: number) => {
    const k = offset / 1000;
    const m = offset / 1000;
    const t = POP + offset;
    const ox = 0;
    let oy = 0;
    let sx = 1;
    let sy = 1;
    // The hop window is 1.2 s (T:1643); past it the pose carries only the mood accent.
    if (k >= 0 && k < 1.2) {
      if (k < 0.14) {
        const a = Math.sin(((k / 0.14) * Math.PI) / 2);
        sy = 1 - 0.2 * a;
        sx = 1 + 0.14 * a;
        oy += 0.5 * a;
      } else if (k < 0.52) {
        const h = (k - 0.14) / 0.38;
        oy -= 1.7 * Math.sin(h * Math.PI);
        sy = 1 + 0.14 * Math.cos(h * Math.PI);
        sx = 1 - 0.1 * Math.cos(h * Math.PI);
      } else {
        const q = settle(k - 0.52, 0.2, 19, 5.5);
        sy = 1 - q;
        sx = 1 + q * 0.8;
      }
    }
    // The meh accent (T:1652), from the same mood change.
    oy += settle(m, 0.3, 6, 3) + Math.sin(t * 0.002) * 0.05;
    return { ox, oy, rot: 0, sx, sy };
  };

  it("matches the reference formula at 0, 140, 520, 900 and 1200 ms", () => {
    for (const offset of [0, 140, 520, 900, 1200]) {
      const pose = mascotPose({
        mood: "meh",
        t: POP + offset,
        moodT: POP,
        popT: POP,
        reducedMotion: false,
      });
      const w = want(offset);
      expect(pose.ox, `ox at ${offset}`).toBeCloseTo(w.ox, 3);
      expect(pose.oy, `oy at ${offset}`).toBeCloseTo(w.oy, 3);
      expect(pose.rot, `rot at ${offset}`).toBeCloseTo(w.rot, 3);
      expect(pose.sx, `sx at ${offset}`).toBeCloseTo(w.sx, 3);
      expect(pose.sy, `sy at ${offset}`).toBeCloseTo(w.sy, 3);
    }
  });

  it("is at rest again at 1200 ms: no squash, no stretch", () => {
    const pose = mascotPose({
      mood: "meh",
      t: POP + 1200,
      moodT: POP,
      popT: POP,
      reducedMotion: false,
    });
    expect(pose.sx).toBe(1);
    expect(pose.sy).toBe(1);
  });

  it("never hops under reduced motion", () => {
    const pose = mascotPose({
      mood: "meh",
      t: POP + 140,
      moodT: POP,
      popT: POP,
      reducedMotion: true,
    });
    expect(pose).toEqual({ ox: 0, oy: 0, rot: 0, sx: 1, sy: 1 });
  });
});

describe("the feed glow (T:1680-1686)", () => {
  it("decays over 900 ms from the arrival", () => {
    const pop = 5000;
    expect(feedLevel(pop, pop)).toBe(1);
    expect(feedLevel(pop + 450, pop)).toBeCloseTo(0.5, 10);
    expect(feedLevel(pop + 900, pop)).toBe(0);
    expect(feedLevel(pop + 2000, pop)).toBe(0);
  });

  it("draws at (lvl + .8*feed)*fog", () => {
    expect(feedGlowAlpha(0.2, 1, 1)).toBeCloseTo(1, 10);
    expect(feedGlowAlpha(0.2, 0.5, 0.8)).toBeCloseTo((0.2 + 0.4) * 0.8, 10);
    // At 900 ms the feed term is gone and the glow rests at the mood's level.
    expect(feedGlowAlpha(0.2, 0, 0.9)).toBeCloseTo(0.18, 10);
  });

  it("levels the glow by stage and mood (T:1683)", () => {
    expect(glowLevel(2, "think")).toBe(0.2);
    expect(glowLevel(3, "happy")).toBe(0.32);
    expect(glowLevel(4, "smug")).toBe(0.32);
    expect(glowLevel(2, "sad")).toBe(0.12);
  });
});

describe("the flash (T:2527, T:1799, T:1886)", () => {
  it("fills at half the flash value for every tier", () => {
    for (const t of TIERS) {
      const n = arrivalNumbers(t.idx, t.bright, false);
      expect(flashAlpha(n.flash), t.name).toBeCloseTo(n.flash * 0.5, 10);
    }
  });

  it("is gone in about 300 ms, 700 ms reduced", () => {
    const fx = createArrivalFx();
    const start = {
      fail: false,
      rgb: "61,255,122",
      bright: 0.82,
      tierIdx: 3,
      low: false,
      reduced: false,
      at: [0, 0, 0] as const,
      toCam: [1, 0, 0] as const,
      t1: [1, 0, 0] as const,
    };
    fx.start(start);
    expect(fx.flash).toBeCloseTo(0.696, 10);
    fx.update(150, false);
    expect(fx.flash).toBeCloseTo(0.696 - 0.5, 10);
    fx.update(150, false);
    expect(fx.flash).toBeLessThan(0.01);
    // Reduced motion decays by dt/700.
    fx.start({ ...start, reduced: true });
    expect(fx.flash).toBeCloseTo(0.3, 10);
    fx.update(200, true);
    expect(fx.flash).toBeCloseTo(0.3 - 200 / 700, 10);
    fx.update(200, true);
    expect(fx.flash).toBe(0);
  });
});

describe("the bursts and the ring over their lifetimes", () => {
  const start = {
    fail: false,
    rgb: "61,255,122",
    bright: 0.82,
    tierIdx: 3,
    low: false,
    reduced: false,
    at: [0, 0, 0] as const,
    toCam: [1, 0, 0] as const,
    t1: [1, 0, 0] as const,
  };

  it("starts everything in the one step: flash, both bursts and the ring", () => {
    const fx = createArrivalFx();
    fx.start(start);
    const n = arrivalNumbers(3, 0.82, false);
    expect(fx.flash).toBeGreaterThan(0.3);
    expect(fx.sparks).toHaveLength(n.burst1 + n.burst2);
    expect(fx.ring).not.toBeNull();
    // The green burst is in there, the page's own green (T:2529).
    expect(fx.sparks.some((s) => s.rgb === "61,255,122")).toBe(true);
  });

  it("keeps the ring for 800 ms and the bursts for 1100 and 1300 ms", () => {
    const fx = createArrivalFx();
    fx.start(start);
    const total1 = arrivalNumbers(3, 0.82, false).burst1;
    // One frame is 16 ms; `ms` counts the time the fx has actually advanced.
    let ms = 0;
    const step = () => {
      fx.update(16, false);
      ms += 16;
    };
    while (ms <= 780) step();
    expect(fx.ring, "ring alive just before 800 ms").not.toBeNull();
    step();
    expect(fx.ring, "ring gone at 800 ms").toBeNull();
    // Burst 2 (the green 12) dies at 1100 ms, burst 1 at 1300 ms, within one frame.
    while (ms <= 1080) step();
    expect(
      fx.sparks.length,
      "burst 2 still alive before 1100 ms",
    ).toBeGreaterThan(total1);
    step();
    expect(fx.sparks.length, "burst 2 gone at 1100 ms").toBe(total1);
    while (ms <= 1280) step();
    expect(fx.sparks.length, "burst 1 alive before 1300 ms").toBe(total1);
    step();
    expect(fx.sparks, "burst 1 gone at 1300 ms").toHaveLength(0);
  });

  it("biases the sparks toward the camera and drags them", () => {
    const fx = createArrivalFx();
    fx.start(start);
    // Every spark was given a speed; the bias pulls the mean velocity toward the camera.
    const mean =
      fx.sparks.reduce((acc, s) => acc + s.v[0], 0) / fx.sparks.length;
    expect(mean).toBeGreaterThan(0);
    fx.update(16 * 30, false);
    // The drag (.965 per 16 ms, T:1874) shrinks every velocity.
    const fastest = Math.max(
      ...fx.sparks.map((s) => Math.hypot(s.v[0], s.v[1], s.v[2])),
    );
    expect(fastest).toBeLessThan(3.6);
  });
});

describe("the dead end at time zero (T:2538-2550)", () => {
  const start = {
    fail: true,
    rgb: "255,79,216",
    bright: 0.85,
    tierIdx: 0,
    low: false,
    reduced: false,
    at: [0, 0, 0] as const,
    toCam: [1, 0, 0] as const,
    t1: [1, 0, 0] as const,
  };

  it("flashes pink at .3, bursts 36 pink and 10 white, and starts the kick", () => {
    const fx = createArrivalFx();
    fx.start(start);
    expect(fx.flash).toBeCloseTo(0.3, 10);
    expect(fx.flashRgb).toBe(DEAD_END_RGB);
    const n = deadEndNumbers(false);
    expect(fx.sparks).toHaveLength(n.burst1 + n.burst2);
    expect(fx.sparks.filter((s) => s.rgb === DEAD_END_RGB)).toHaveLength(
      n.burst1,
    );
    expect(fx.sparks.filter((s) => s.rgb === "255,255,255")).toHaveLength(
      n.burst2,
    );
    // No ring on a dead end (T:2530 only fires for a success).
    expect(fx.ring).toBeNull();
    // The kick: the camera impulse the overview shake used to do.
    fx.update(90, false);
    expect(fx.kick).toBeGreaterThan(0.5);
  });

  it("calms down under reduced motion: flash .15, no kick", () => {
    const fx = createArrivalFx();
    fx.start({ ...start, reduced: true });
    expect(fx.flash).toBeCloseTo(0.15, 10);
    fx.update(90, true);
    expect(fx.kick).toBe(0);
  });
});

describe("the calm variants", () => {
  const start = {
    fail: false,
    rgb: "61,255,122",
    bright: 0.82,
    tierIdx: 3,
    low: false,
    reduced: false,
    at: [0, 0, 0] as const,
    toCam: [1, 0, 0] as const,
    t1: [1, 0, 0] as const,
  };

  it("drops the ring and slows the flash under reduced motion, bursts stay", () => {
    const fx = createArrivalFx();
    fx.start({ ...start, reduced: true });
    expect(fx.flash).toBeCloseTo(0.3, 10);
    expect(fx.ring).toBeNull();
    const n = arrivalNumbers(3, 0.82, false);
    expect(fx.sparks).toHaveLength(n.burst1 + n.burst2);
    fx.update(200, true);
    expect(fx.flash).toBeCloseTo(0.3 - 200 / 700, 10);
    fx.update(200, true);
    expect(fx.flash).toBe(0);
  });

  it("halves the bursts on the low quality", () => {
    const fx = createArrivalFx();
    fx.start({ ...start, low: true });
    expect(fx.sparks).toHaveLength(12 + 6);
  });
});

describe("the billboard's D-064 floor, extended to the hop", () => {
  const MOODS = ["meh", "happy", "smug", "dizzy"] as const;

  it("keeps the painted box over 56 CSS px through the deepest squash, every stage", () => {
    for (const stage of [0, 1, 2, 3, 4] as const) {
      for (const mood of MOODS) {
        const cells = mascotDrawCells(stage, mood, {});
        const cell = billboardCell(1, cells);
        let x0 = Number.POSITIVE_INFINITY;
        let x1 = Number.NEGATIVE_INFINITY;
        let y0 = Number.POSITIVE_INFINITY;
        let y1 = Number.NEGATIVE_INFINITY;
        for (const c of cells) {
          x0 = Math.min(x0, c.x);
          x1 = Math.max(x1, c.x + c.w);
          y0 = Math.min(y0, c.y);
          y1 = Math.max(y1, c.y + c.h);
        }
        const w = (x1 - x0) * cell * 0.9; // the hop's narrowest stretch (T:1645)
        const h = (y1 - y0) * cell * 0.8; // the hop's deepest squash (T:1644)
        // One ulp of slack: the floor itself is exact up to floating point.
        expect(w, `${mood} stage ${stage} width`).toBeGreaterThanOrEqual(
          56 - 1e-9,
        );
        expect(h, `${mood} stage ${stage} height`).toBeGreaterThanOrEqual(
          56 - 1e-9,
        );
      }
    }
  });

  it("leaves a big enough billboard at its projected size alone", () => {
    const cells = mascotDrawCells(2, "happy", {});
    expect(billboardCell(20, cells)).toBe(20);
    expect(billboardCell(1, cells)).toBeGreaterThan(1);
  });

  it("paints two separate dark eyes and a mouth for every arrival mood", () => {
    for (const stage of [2, 3] as const) {
      for (const mood of MOODS) {
        const dark = mascotDrawCells(stage, mood, {}).filter(
          (c) => c.fill === "#07100b",
        );
        expect(dark.length, `${mood} stage ${stage}`).toBeGreaterThan(2);
        let x0 = Number.POSITIVE_INFINITY;
        let x1 = Number.NEGATIVE_INFINITY;
        for (const c of dark) {
          x0 = Math.min(x0, c.x);
          x1 = Math.max(x1, c.x + c.w);
        }
        const mid = (x0 + x1) / 2;
        // An eye on each side of the head, and a mouth cell below the eyes.
        expect(
          dark.some((c) => c.x + c.w / 2 < mid),
          `${mood} left eye`,
        ).toBe(true);
        expect(
          dark.some((c) => c.x + c.w / 2 >= mid),
          `${mood} right eye`,
        ).toBe(true);
        const eyeBottom = Math.max(
          ...dark
            .filter((c) => c.y + c.h / 2 < (mood === "dizzy" ? 4.4 : 4.5))
            .map((c) => c.y + c.h),
        );
        expect(
          dark.some(
            (c) => c.y >= eyeBottom - 0.01 && c.y + c.h / 2 > eyeBottom - 0.01,
          ),
          `${mood} mouth`,
        ).toBe(true);
      }
    }
  });
});
