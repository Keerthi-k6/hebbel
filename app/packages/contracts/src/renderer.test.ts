import { describe, expect, it } from "vitest";
import {
  BatchPlanSchema,
  DEFAULT_TOPOLOGY,
  NetworkTopologySchema,
} from "./renderer";

const plan = {
  position: 1,
  tier: "fine",
  activeEdges: [{ layer: 1, from: 0, to: 2 }],
  path: [
    { layer: 0, index: 0 },
    { layer: 1, index: 2 },
  ],
  reachesOutput: true,
  deadNeuron: null,
  weightDeltas: [{ edge: { layer: 1, from: 0, to: 2 }, from: 0.1, to: 0.3 }],
  lossBefore: 1,
  lossAfter: 0.9,
};

describe("renderer data contracts", () => {
  it("accepts the default topology and a batch plan", () => {
    expect(NetworkTopologySchema.safeParse(DEFAULT_TOPOLOGY).success).toBe(
      true,
    );
    expect(BatchPlanSchema.safeParse(plan).success).toBe(true);
  });
  it("accepts a hallucination plan with a dead neuron", () => {
    expect(
      BatchPlanSchema.safeParse({
        ...plan,
        tier: "hall",
        reachesOutput: false,
        deadNeuron: { layer: 2, index: 1 },
      }).success,
    ).toBe(true);
  });
  it("rejects position 8, an edge into layer 0, and a one-layer topology", () => {
    expect(BatchPlanSchema.safeParse({ ...plan, position: 8 }).success).toBe(
      false,
    );
    expect(
      BatchPlanSchema.safeParse({
        ...plan,
        activeEdges: [{ layer: 0, from: 0, to: 0 }],
      }).success,
    ).toBe(false);
    expect(NetworkTopologySchema.safeParse({ layers: [7] }).success).toBe(
      false,
    );
  });
});
