import type { TierId } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { createAudio } from "../audio";
import {
  DEFAULT_WHOOSH_MS,
  type DirectorAudio,
  isStrongTier,
  neuronPan,
  whooshMs,
} from "./audio-cues";

describe("whoosh length", () => {
  it("follows the tier's flight time", () => {
    expect(whooshMs("frontier", false, false)).toBe(2700);
    expect(whooshMs("slop", false, false)).toBe(5600);
    expect(whooshMs("hall", false, false)).toBe(4300);
  });
  it("fast mode and reduced effects halve it", () => {
    expect(whooshMs("fine", true, false)).toBe(2000);
    expect(whooshMs("fine", false, true)).toBe(2000);
    expect(whooshMs("fine", true, true)).toBe(1000);
  });
  it("falls back to the default for a tier without a flight time (failure path)", () => {
    expect(whooshMs("mystery" as TierId, false, false)).toBe(DEFAULT_WHOOSH_MS);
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

describe("neuron pan", () => {
  it("sweeps from the left to the right with the steps", () => {
    expect(neuronPan(0, 4)).toBe(-1);
    expect(neuronPan(1, 4)).toBe(-0.5);
    expect(neuronPan(2, 4)).toBe(0);
    expect(neuronPan(3, 4)).toBe(0.5);
  });
  it("stays inside the speakers and survives a bad count (failure path)", () => {
    expect(neuronPan(9, 4)).toBe(1);
    expect(neuronPan(-1, 4)).toBe(-1);
    expect(neuronPan(0, 0)).toBe(0);
    expect(neuronPan(2, -3)).toBe(0);
    expect(neuronPan(1, Number.NaN)).toBe(0);
  });
});

describe("DirectorAudio", () => {
  it("the real audio module satisfies the director's interface", () => {
    const a = createAudio({ AudioContext: null, storage: null });
    const d: DirectorAudio = a;
    expect(d).toBe(a);
  });
});
