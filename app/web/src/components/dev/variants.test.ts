import { describe, expect, it } from "vitest";
import { fakeNetwork, fakePlan, LAYERS } from "./fixtures";
import { HOOK_ORDER, isBuilt, orderProblem, VARIANTS } from "./variants";

describe("gallery variants", () => {
  it("lists canvas only, and it is built", () => {
    expect(VARIANTS.map((v) => v.id)).toEqual(["canvas"]);
    expect(VARIANTS.every(isBuilt)).toBe(true);
  });

  it("reports an unbuilt variant as not built", () => {
    expect(isBuilt({ id: "canvas", load: null })).toBe(false);
  });

  it("has no pixi or three variant", () => {
    const ids = VARIANTS.map((v) => v.id as string);
    expect(ids).not.toContain("pixi");
    expect(ids).not.toContain("three");
  });

  it("loads the canvas renderer only when asked, and it reports id canvas", async () => {
    const load = VARIANTS[0]?.load;
    if (!load) throw new Error("canvas must be built");
    const renderer = await load();
    expect(renderer.id).toBe("canvas");
  });
});

describe("hook order check", () => {
  it("accepts route, signal, backward", () => {
    expect(orderProblem(HOOK_ORDER)).toBeNull();
  });
  it("flags signal before route", () => {
    expect(orderProblem(["onSignalArrived", "onRouteLaid"])).toMatch(/call 1/);
  });
  it("flags a fourth call", () => {
    expect(orderProblem([...HOOK_ORDER, "onRouteLaid"])).toMatch(/call 4/);
  });
});

describe("fake data", () => {
  it("builds consistent network sizes", () => {
    const n = fakeNetwork();
    expect(n.neuronLevels.length).toBe(LAYERS.reduce((a, b) => a + b, 0));
    expect(n.inputs.length).toBe(7);
  });
  it("dead-end plan stops early and does not reach the output", () => {
    const p = fakePlan("fine", true);
    expect(p.reachesOutput).toBe(false);
    expect(p.deadNeuron).not.toBeNull();
    expect(fakePlan("fine", false).path.length).toBe(LAYERS.length);
  });
});
