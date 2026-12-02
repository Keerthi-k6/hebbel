import { describe, expect, it } from "vitest";
import {
  BATCHES,
  LAB_PROMPTS,
  LAB_SHARE,
  labBatch,
  labNetwork,
  networkBefore,
  scriptedTier,
  stripAt,
  TIER_SCRIPT,
  tierFor,
} from "./fixtures";

describe("lab fixtures", () => {
  it("gives the same batch on every call", () => {
    expect(labBatch(3, "fine")).toEqual(labBatch(3, "fine"));
    expect(labNetwork(5).edgeWeights).toEqual(labNetwork(5).edgeWeights);
  });

  it("has seven invented prompts and a script of seven tiers", () => {
    expect(LAB_PROMPTS).toHaveLength(BATCHES);
    expect(TIER_SCRIPT).toHaveLength(BATCHES);
    expect(LAB_SHARE.tiers).toHaveLength(BATCHES);
  });

  it("picks the tier: scripted by position, forced, or the dead end", () => {
    expect(tierFor(3, "scripted", false)).toBe(TIER_SCRIPT[2]);
    expect(tierFor(3, "frontier", false)).toBe("frontier");
    expect(tierFor(3, "frontier", true)).toBe("hall");
  });

  it("plans a dead end that stops short with a dead neuron", () => {
    const b = labBatch(2, tierFor(2, "scripted", true));
    expect(b.plan.reachesOutput).toBe(false);
    expect(b.plan.deadNeuron).not.toBeNull();
    expect(b.after.deadToday).toHaveLength(1);
  });

  it("changes the network between positions", () => {
    expect(networkBefore(1).loss).not.toBe(networkBefore(4).loss);
  });

  it("builds the status strip from the script", () => {
    expect(stripAt(3, null)).toEqual([
      scriptedTier(1),
      scriptedTier(2),
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(stripAt(3, "fine")[2]).toBe("fine");
  });

  it("rejects positions outside 1 to 7", () => {
    expect(() => labBatch(0, "fine")).toThrow(RangeError);
    expect(() => networkBefore(8)).toThrow(RangeError);
    expect(() => scriptedTier(1.5)).toThrow(RangeError);
  });
});
