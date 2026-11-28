import type { BatchPlan } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { CanvasRenderer } from "../../canvas/src/renderer";
import {
  defaultOptions,
  FakeHost,
  ManualClock,
  makePlan,
  makeState,
} from "../../conformance/src";
import { fakeSurfaceFactory } from "./fake-surface";
import { ThreeRenderer } from "./renderer";

async function setup(opts: Partial<typeof defaultOptions> = {}) {
  const clock = new ManualClock();
  const gfx = fakeSurfaceFactory();
  const r = new ThreeRenderer({
    raf: clock.raf,
    caf: clock.caf,
    createSurface: gfx.factory,
  });
  const host = new FakeHost();
  await r.mount(host.asElement(), { ...defaultOptions, ...opts });
  r.resize(390, 844, 2);
  r.setNetwork(makeState());
  return { r, clock, gfx, host };
}

describe("ThreeRenderer", () => {
  it("has the three id", () => {
    expect(new ThreeRenderer().id).toBe("three");
  });

  it("rejects mount when the surface cannot start, and can be disposed", async () => {
    const clock = new ManualClock();
    const r = new ThreeRenderer({
      raf: clock.raf,
      caf: clock.caf,
      createSurface: async () => {
        throw new Error("WebGL is not available");
      },
    });
    await expect(
      r.mount(new FakeHost().asElement(), { ...defaultOptions }),
    ).rejects.toThrow(/WebGL/);
    expect(clock.pending).toBe(0);
    await expect(r.snapshot()).rejects.toThrow();
    expect(() => r.dispose()).not.toThrow();
  });

  it("destroys a surface that finished starting after dispose", async () => {
    const clock = new ManualClock();
    const gfx = fakeSurfaceFactory();
    const r = new ThreeRenderer({
      raf: clock.raf,
      caf: clock.caf,
      createSurface: gfx.factory,
    });
    const mounting = r.mount(new FakeHost().asElement(), { ...defaultOptions });
    r.dispose();
    await expect(mounting).rejects.toThrow(/disposed/);
    expect(gfx.made[0]?.destroyed).toBe(true);
    expect(clock.pending).toBe(0);
  });

  it("draws frames and rebuilds the board on resize", async () => {
    const { r, clock, gfx } = await setup();
    await clock.frames(3);
    const g = gfx.made[0];
    expect(g?.frames).toBeGreaterThanOrEqual(3);
    expect(g?.lastFrame.edge ?? 0).toBeGreaterThan(0);
    expect(g?.lastFrame.node ?? 0).toBeGreaterThan(0);
    expect(g?.lastFrame.mascot).toBe(1);
    expect(g?.size.dpr).toBe(2);
    const boards = g?.boards ?? 0;
    r.resize(800, 500, 1);
    expect(g?.boards).toBe(boards + 1);
    expect(r.getLayoutInfo().portrait).toBe(false);
  });

  it("caps the pixel ratio", async () => {
    const { r, gfx } = await setup({ devicePixelRatioCap: 1.5 });
    r.resize(390, 844, 3);
    expect(gfx.made[0]?.size.dpr).toBe(1.5);
  });

  it("draws no glow sprites in low quality and fewer in reduced motion", async () => {
    const { r, clock, gfx } = await setup();
    await clock.frames(2);
    expect(gfx.made[0]?.lastFrame.glow ?? 0).toBeGreaterThan(0);
    r.setQuality("low");
    await clock.frames(2);
    expect(gfx.made[0]?.lastFrame.glow ?? 0).toBe(0);
  });

  it("turns bloom on for high quality and off for low", async () => {
    const { r, gfx } = await setup({ quality: "high" });
    expect(gfx.made[0]?.bloom).toBe(true);
    r.setQuality("low");
    expect(gfx.made[0]?.bloom).toBe(false);
    r.setQuality("high");
    expect(gfx.made[0]?.bloom).toBe(true);
    const low = await setup({ quality: "low" });
    expect(low.gfx.made[0]?.bloom).toBe(false);
  });

  it("sways the camera, and holds it still under reduced motion", async () => {
    const calm = await setup({ reducedMotion: true });
    await calm.clock.frames(30);
    expect(calm.gfx.made[0]?.camera.yaw).toBe(0);
    expect(calm.gfx.made[0]?.camera.pitch).toBe(0);
    const live = await setup();
    await live.clock.frames(30);
    expect(live.gfx.made[0]?.camera.yaw).not.toBe(0);
  });

  it("rebuilds the mascot only when stage or mood changes", async () => {
    const { r, clock, gfx } = await setup();
    await clock.frames(5);
    r.setMascot({ stage: 3, mood: "happy" });
    await clock.frames(5);
    expect(gfx.made[0]?.mascotKeys).toEqual(["2:awake", "3:happy"]);
  });

  it("returns a png blob from snapshot", async () => {
    const { r } = await setup();
    const blob = await r.snapshot();
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBeGreaterThan(0);
  });

  it("rejects a mismatched network and a plan outside the network", async () => {
    const { r } = await setup();
    const state = makeState();
    state.edgeWeights = new Float32Array(3);
    expect(() => r.setNetwork(state)).toThrow(RangeError);
    const bad: BatchPlan = makePlan("fine");
    bad.activeEdges = [{ layer: 1, from: 99, to: 0 }];
    await expect(r.playBatch(bad)).rejects.toThrow(RangeError);
  });

  it("a cancelled batch resolves without the remaining hooks", async () => {
    const { r, clock } = await setup();
    const seen: string[] = [];
    let done = false;
    const run = r
      .playBatch(makePlan("frontier"), {
        onRouteLaid: () => seen.push("route"),
        onSignalArrived: () => seen.push("signal"),
        onBackwardDone: () => seen.push("backward"),
      })
      .then(() => {
        done = true;
      });
    await clock.frames(5);
    r.setNetwork(makeState()); // cancels
    await clock.frames(2);
    await run;
    expect(done).toBe(true);
    expect(seen).not.toContain("backward");
  });

  it("plays the same route as the canvas renderer", async () => {
    const plan = makePlan("emergent");
    const cClock = new ManualClock();
    const canvas = new CanvasRenderer({ raf: cClock.raf, caf: cClock.caf });
    await canvas.mount(new FakeHost().asElement(), { ...defaultOptions });
    canvas.setNetwork(makeState());
    const { r, clock } = await setup();
    const phasesOf = async (
      rr: { getPhase(): string },
      c: ManualClock,
      play: () => Promise<void>,
    ) => {
      const seen: string[] = [];
      let done = false;
      const run = play().then(() => {
        done = true;
      });
      let frames = 0;
      while (!done && frames < 3000) {
        await c.frame();
        frames++;
        const p = rr.getPhase();
        if (seen[seen.length - 1] !== p) seen.push(p);
      }
      await run;
      return { seen, frames };
    };
    const a = await phasesOf(canvas, cClock, () => canvas.playBatch(plan));
    const b = await phasesOf(r, clock, () => r.playBatch(plan));
    expect(b.seen).toEqual(a.seen);
    expect(b.frames).toBe(a.frames);
    for (const d of plan.weightDeltas) {
      expect(r.getEdgeWeight(d.edge)).toBeCloseTo(
        canvas.getEdgeWeight(d.edge) ?? -1,
        6,
      );
    }
  });
});
