import { describe, expect, it } from "vitest";
import { CHASE_FX } from "../tunnel-look";
import {
  createPassFx,
  newlyPassed,
  type PassStart,
  passSparksOf,
} from "./chase-scene";

/**
 * The per-neuron flight effects (arrival-compare item 12), pinned to the terminal page's
 * onPass (T:1824-1836) and its pass loop (T:1868-1869). One frame is 16 ms in every loop.
 */

const start = (over: Partial<PassStart> = {}): PassStart => ({
  at: [10, 20, 30],
  rgb: "61,255,122",
  sparks: 12,
  bright: 0.82,
  flare: 0.3,
  low: false,
  reduced: false,
  ...over,
});

describe("the pass burst (T:1829)", () => {
  it("bursts the tier's sparks at the neuron, at the page's speed and life", () => {
    const fx = createPassFx();
    fx.pass(start());
    expect(fx.sparks).toHaveLength(12);
    // Speed 1.2 + bright * 1.6 = 2.512 at the fine tier's brightness; every spark was
    // given a share of it.
    const fastest = Math.max(
      ...fx.sparks.map((s) => Math.hypot(s.v[0], s.v[1], s.v[2])),
    );
    expect(fastest).toBeGreaterThan(0);
    expect(fastest).toBeLessThanOrEqual(2.512 * 1.25 + 1e-9);
    // Life 700 ms: alive just before, gone just after (one frame is 16 ms).
    let ms = 0;
    while (ms <= 660) {
      fx.update(16);
      ms += 16;
    }
    expect(fx.sparks.length, "alive before 700 ms").toBeGreaterThan(0);
    while (ms <= 720) {
      fx.update(16);
      ms += 16;
    }
    expect(fx.sparks, "gone at 700 ms").toHaveLength(0);
  });

  it("thirds the burst on the low quality, and sparks nothing without a count", () => {
    const fx = createPassFx();
    fx.pass(start({ low: true }));
    expect(fx.sparks).toHaveLength(Math.ceil(12 / 3));
    const quiet = createPassFx();
    quiet.pass(start({ sparks: 0 }));
    expect(quiet.sparks).toHaveLength(0);
  });

  it("keeps bursting while the flight passes neuron after neuron", () => {
    const fx = createPassFx();
    fx.pass(start());
    fx.update(16);
    fx.pass(start({ at: [40, 20, 30] }));
    expect(fx.sparks.length).toBe(24);
  });
});

describe("the pass kick and the flare (T:1831-1835)", () => {
  it("kicks the camera on every pass and calms down again", () => {
    const fx = createPassFx();
    fx.pass(start({ flare: 0 }));
    fx.update(16);
    expect(fx.kick).toBeGreaterThan(0.1);
    let ms = 16;
    while (ms < 1200) {
      fx.update(16);
      ms += 16;
    }
    expect(fx.kick).toBeLessThan(0.01);
  });

  it("flares and flashes for a tier with flare, at a tenth of it", () => {
    const fx = createPassFx();
    fx.pass(start({ flare: 0.65 }));
    expect(fx.flare).toBeCloseTo(0.65, 10);
    expect(fx.flash).toBeCloseTo(0.065, 10);
    expect(fx.flashRgb).toBe("61,255,122");
  });

  it("holds the flare to one per 340 ms, but keeps sparking and kicking (failure path)", () => {
    const fx = createPassFx();
    fx.pass(start({ flare: 0.65 }));
    fx.update(16);
    const flareAt = fx.flare;
    fx.pass(start({ flare: 0.65 }));
    // Inside the 340 ms window: no second flare, and the flash only decays — it is not
    // raised again. The kick re-fires all the same.
    expect(fx.flare).toBeCloseTo(flareAt, 10);
    expect(fx.flash).toBeCloseTo(0.065 - 16 / 300, 10);
    for (let ms = 16; ms < 360; ms += 16) fx.update(16);
    fx.pass(start({ flare: 0.3 }));
    expect(fx.flare).toBeCloseTo(0.3, 6);
  });

  it("never flares for a tier without one, and stays calm under reduced motion", () => {
    const calm = createPassFx();
    calm.pass(start({ flare: 0 }));
    expect(calm.flare).toBe(0);
    expect(calm.flash).toBe(0);
    const reduced = createPassFx();
    reduced.pass(start({ flare: 0.65, reduced: true }));
    expect(reduced.kick).toBe(0);
    expect(reduced.flare).toBe(0);
    // The burst still fires under reduced motion (T:1829 runs before the reduceMotion bail).
    expect(reduced.sparks).toHaveLength(12);
  });

  it("decays the flash and the flare over their windows", () => {
    const fx = createPassFx();
    fx.pass(start({ flare: 0.65 }));
    fx.update(10);
    expect(fx.flare).toBeCloseTo(0.65 - 10 / 380, 10);
    expect(fx.flash).toBeCloseTo(0.065 - 10 / 300, 10);
    for (let ms = 10; ms < 420; ms += 16) fx.update(16);
    expect(fx.flare).toBe(0);
    expect(fx.flash).toBe(0);
  });
});

describe("the pass schedule (T:1868-1869)", () => {
  /** Node distances like a real route's: the input at 110, then neurons every so often. */
  const nodeD = [110, 260, 410, 560, 710, 860];

  it("passes each node once the head is within a unit of it", () => {
    expect(newlyPassed(nodeD, 110, 1)).toEqual([]);
    expect(newlyPassed(nodeD, 258, 1)).toEqual([]);
    expect(newlyPassed(nodeD, 259, 1)).toEqual([1]);
    expect(newlyPassed(nodeD, 260, 1)).toEqual([1]);
    expect(newlyPassed(nodeD, 500, 1)).toEqual([1, 2]);
    expect(newlyPassed(nodeD, 860, 1)).toEqual([1, 2, 3, 4, 5]);
  });

  it("continues from where the caller left off, and never repeats a node", () => {
    expect(newlyPassed(nodeD, 500, 1)).toEqual([1, 2]);
    expect(newlyPassed(nodeD, 500, 3)).toEqual([]);
    expect(newlyPassed(nodeD, 700, 3)).toEqual([3]);
  });

  it("stops at the first node not yet reached (failure path)", () => {
    // A head that has skipped ahead still cannot pass a node it has not reached.
    expect(newlyPassed(nodeD, 420, 1)).toEqual([1, 2]);
    expect(newlyPassed(nodeD, 420, 1)).not.toContain(3);
    expect(newlyPassed([], 900, 1)).toEqual([]);
  });
});

describe("the pass spark count (T:619-626)", () => {
  it("reads the tier's own spark count off the setup's numbers", () => {
    const tiers = Object.entries(CHASE_FX);
    expect(tiers.length).toBeGreaterThanOrEqual(5);
    for (const [name, fx] of tiers) {
      const setup = {
        route: {},
        fail: false,
        tube: fx.tube,
        gap: fx.gap,
        rails: fx.rails,
        roll: fx.roll,
        fovPulse: fx.fovPulse,
        stage: 2,
        strong: false,
      } as unknown as Parameters<typeof passSparksOf>[0];
      expect(passSparksOf(setup), name).toBe(fx.sparks);
    }
  });

  it("sparks nothing for a setup that matches no tier (failure path)", () => {
    const setup = {
      tube: 3,
      gap: 99,
      rails: 1,
      roll: 0,
      fovPulse: 0,
      stage: 2,
      strong: false,
    } as unknown as Parameters<typeof passSparksOf>[0];
    expect(passSparksOf(setup)).toBe(0);
  });
});
