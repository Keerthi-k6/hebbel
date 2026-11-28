import { describe, expect, it } from "vitest";
import { fakeNetwork, fakePlan, LAYERS } from "./fixtures";
import { HOOK_ORDER, isBuilt, orderProblem, VARIANTS } from "./variants";

describe("gallery variants", () => {
  it("lists canvas, pixi and three, all built", () => {
    expect(VARIANTS.map((v) => v.id)).toEqual(["canvas", "pixi", "three"]);
    expect(VARIANTS.every(isBuilt)).toBe(true);
  });

  it("reports an unbuilt variant as not built", () => {
    expect(isBuilt({ id: "pixi", load: null })).toBe(false);
  });

  it.each(["pixi", "three"] as const)(
    "loads %s only when asked, and it reports its id",
    async (id) => {
      const load = VARIANTS.find((v) => v.id === id)?.load;
      if (!load) throw new Error(`${id} must be built`);
      const renderer = await load();
      expect(renderer.id).toBe(id);
    },
  );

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
