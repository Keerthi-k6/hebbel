import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type BatchHooks,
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

  it("keeps BatchHooks additive: old hooks alone and onLayerLit both fit", () => {
    const oldOnly = {
      onRouteLaid() {},
      onSignalArrived() {},
      onBackwardDone() {},
    };
    const withLayer = {
      ...oldOnly,
      onLayerLit(_step: number, _steps: number) {},
    };
    expectTypeOf(oldOnly).toExtend<BatchHooks>();
    expectTypeOf(withLayer).toExtend<BatchHooks>();
    expectTypeOf<
      NonNullable<BatchHooks["onLayerLit"]>
    >().parameters.toEqualTypeOf<[step: number, steps: number]>();
    // @ts-expect-error onLayerLit takes numbers, not strings
    const bad: BatchHooks = { onLayerLit(_step: string, _steps: string) {} };
    expect(bad).toBeDefined();
  });

  it("keeps BatchHooks additive: the trace hooks are optional and typed", () => {
    const oldOnly = {
      onLayerLit(_step: number, _steps: number) {},
      onRouteLaid() {},
      onSignalArrived() {},
      onBackwardDone() {},
    };
    const withTrace = {
      ...oldOnly,
      onTraceNode(_index: number, _count: number, _pan: number) {},
      onTraceFizzle() {},
      onTraceDone() {},
    };
    expectTypeOf(oldOnly).toExtend<BatchHooks>();
    expectTypeOf(withTrace).toExtend<BatchHooks>();
    expectTypeOf<
      NonNullable<BatchHooks["onTraceNode"]>
    >().parameters.toEqualTypeOf<[index: number, count: number, pan: number]>();
    const badIndex: BatchHooks = {
      // @ts-expect-error onTraceNode takes numbers, not strings
      onTraceNode(_index: string, _count: number, _pan: number) {},
    };
    const badFizzle: BatchHooks = {
      // @ts-expect-error onTraceFizzle takes no parameters
      onTraceFizzle(_why: string) {},
    };
    expect(badIndex).toBeDefined();
    expect(badFizzle).toBeDefined();
  });
});
