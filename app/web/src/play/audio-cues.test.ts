import type { TierId } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { createAudio } from "../audio";
import {
  DEFAULT_WHOOSH_MS,
  type DirectorAudio,
  FAST_FACTOR,
  isStrongTier,
  neuronPan,
  ROUTE_CLAMP_MAX,
  ROUTE_CLAMP_MIN,
  routeGaps,
  THINK_BLOOP_MS,
  whooshMs,
} from "./audio-cues";

describe("whoosh length (item 19)", () => {
  it("scales the flight time by the route-length clamp (T:2483)", () => {
    // A success on the default topology: 5 layer gaps of 135 units, clamp 675/700.
    const success = whooshMs("fine", false, false, routeGaps(true, 5, null));
    expect(success).toBe(Math.round(4000 * (675 / 700)));
    // A dead end at layer 2: 270 units, under the .55 floor.
    const dead = whooshMs("hall", false, false, routeGaps(false, 5, 2));
    expect(dead).toBe(Math.round(4300 * ROUTE_CLAMP_MIN));
    // A long route clamps at the top: 12 gaps of 135 = 1620 units, 1620/700 > 1.4.
    const long = whooshMs("slop", false, false, 12);
    expect(long).toBe(Math.round(5600 * ROUTE_CLAMP_MAX));
  });

  it("runs fast mode at the reference's .35 factor, not half", () => {
    expect(FAST_FACTOR).toBe(0.35);
    const base = whooshMs("fine", false, false, 5);
    expect(whooshMs("fine", true, false, 5)).toBe(Math.round(base * 0.35));
    expect(whooshMs("fine", true, false, 5)).not.toBe(Math.round(base / 2));
  });

  it("keeps the calm half under reduced effects", () => {
    const base = whooshMs("fine", false, false, 5);
    expect(whooshMs("fine", false, true, 5)).toBe(Math.round(base / 2));
    expect(whooshMs("fine", true, true, 5)).toBe(Math.round(base * 0.35 * 0.5));
  });

  it("falls back to the default for a tier without a flight time (failure path)", () => {
    expect(whooshMs("mystery" as TierId, false, false, 5)).toBe(
      Math.round(DEFAULT_WHOOSH_MS * (675 / 700)),
    );
  });

  it("estimates the route's gaps from the plan's shape", () => {
    expect(routeGaps(true, 5, null)).toBe(5);
    expect(routeGaps(false, 5, 2)).toBe(2);
    expect(routeGaps(false, 5, null)).toBe(1);
    expect(routeGaps(true, 0, null)).toBe(1);
  });
});

describe("think bloops (item 20)", () => {
  it("blips every 420 ms, the reference's cadence (T:1873)", () => {
    expect(THINK_BLOOP_MS).toBe(420);
  });
});

describe("strong tiers", () => {
  it("emergent and frontier are strong, the rest are not", () => {
    for (const t of ["hall", "slop", "baseline", "fine"] as const)
      expect(isStrongTier(t)).toBe(false);
    expect(isStrongTier("emergent")).toBe(true);
    expect(isStrongTier("frontier")).toBe(true);
  });
});

describe("neuron pan (item 11)", () => {
  it("is 0 for the first note, then alternates right and left at .3 (T:2503, T:2508)", () => {
    expect(neuronPan(0)).toBe(0);
    expect(neuronPan(1)).toBe(0.3);
    expect(neuronPan(2)).toBe(-0.3);
    expect(neuronPan(3)).toBe(0.3);
    expect(neuronPan(4)).toBe(-0.3);
    expect(neuronPan(5)).toBe(0.3);
  });

  it("never sweeps, and survives a bad step (failure path)", () => {
    // The old sweep would give -1 at the first note and +1 at the last.
    expect(neuronPan(0)).not.toBe(-1);
    expect(neuronPan(5)).not.toBe(1);
    expect(Math.abs(neuronPan(99))).toBe(0.3);
    expect(neuronPan(-1)).toBe(0);
    expect(neuronPan(Number.NaN)).toBe(0);
  });
});

describe("DirectorAudio", () => {
  it("the real audio module satisfies the director's interface", () => {
    const a = createAudio({ AudioContext: null, storage: null });
    const d: DirectorAudio = a;
    expect(d).toBe(a);
  });
});
