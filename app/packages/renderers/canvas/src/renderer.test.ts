import type { BatchPlan } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  defaultOptions,
  FakeHost,
  ManualClock,
  makePlan,
  makeState,
} from "../../conformance/src";
import { CanvasRenderer } from "./renderer";

async function setup(options = defaultOptions, hostOpts = {}) {
  const clock = new ManualClock();
  const host = new FakeHost(hostOpts);
  const r = new CanvasRenderer({ raf: clock.raf, caf: clock.caf });
  await r.mount(host.asElement(), { ...options });
  return { clock, host, r };
}

describe("CanvasRenderer", () => {
  it("rejects mount when 2D canvas is not available", async () => {
    const clock = new ManualClock();
    const host = new FakeHost({ has2d: false });
    const r = new CanvasRenderer({ raf: clock.raf, caf: clock.caf });
    await expect(
      r.mount(host.asElement(), { ...defaultOptions }),
    ).rejects.toThrow(/2D canvas/);
    expect(clock.pending).toBe(0);
  });

  it("caps the device pixel ratio at 2", async () => {
    const { r, host } = await setup();
    r.resize(390, 844, 3);
    expect(r.getLayoutInfo().dpr).toBe(2);
    expect(host.children[0]?.width).toBe(780);
    r.resize(390, 844, 1.5);
    expect(r.getLayoutInfo().dpr).toBe(1.5);
    r.dispose();
  });

  it("respects a lower cap from the options", async () => {
    const { r } = await setup({ ...defaultOptions, devicePixelRatioCap: 1 });
    r.resize(390, 844, 3);
    expect(r.getLayoutInfo().dpr).toBe(1);
  });

  it("chooses portrait or landscape from the size, or from the option", async () => {
    const { r } = await setup();
    r.resize(390, 844, 1);
    expect(r.getLayoutInfo().portrait).toBe(true);
    r.resize(1440, 900, 1);
    expect(r.getLayoutInfo().portrait).toBe(false);
    const forced = await setup({ ...defaultOptions, orientation: "portrait" });
    forced.r.resize(1440, 900, 1);
    expect(forced.r.getLayoutInfo().portrait).toBe(true);
  });

  it("never shows the route and the signal together", async () => {
    const { r, clock } = await setup();
    r.setNetwork(makeState());
    const phases: string[] = [];
    let done = false;
    const run = r.playBatch(makePlan("fine")).then(() => {
      done = true;
    });
    await clock.until(() => {
      phases.push(r.getPhase());
      return done;
    }, 4000);
    await run;
    const order = phases.filter(
      (p, i) => p !== phases[i - 1] && !(i === 0 && p === "idle"),
    );
    expect(order).toEqual(["route", "signal", "backward", "idle"]);
  });

  it("starts a hallucination signal and ends it at the dead neuron", async () => {
    const { r, clock } = await setup();
    r.setNetwork(makeState());
    const hooks: string[] = [];
    let done = false;
    const run = r
      .playBatch(makePlan("hall", true), {
        onSignalArrived: () => hooks.push("signal"),
        onBackwardDone: () => hooks.push("back"),
      })
      .then(() => {
        done = true;
      });
    await clock.until(() => done, 4000);
    await run;
    expect(hooks).toEqual(["signal", "back"]);
  });

  it("applies the weight deltas by the end of the backward pass", async () => {
    for (const hallucination of [false, true]) {
      const { r, clock } = await setup();
      r.setNetwork(makeState());
      const plan = makePlan(hallucination ? "hall" : "fine", hallucination);
      const ref = plan.weightDeltas[0]?.edge;
      if (!ref) throw new Error("plan has no deltas");
      expect(r.getEdgeWeight(ref)).toBeCloseTo(0.1);
      let done = false;
      const run = r.playBatch(plan).then(() => {
        done = true;
      });
      await clock.until(() => done, 4000);
      await run;
      expect(r.getEdgeWeight(ref)).toBeCloseTo(hallucination ? 0.04 : 0.5);
    }
  });

  it("cancels the previous batch when a new one starts, without its hooks", async () => {
    const { r, clock } = await setup();
    const seen: string[] = [];
    const first = r.playBatch(makePlan("fine"), {
      onBackwardDone: () => seen.push("first"),
    });
    await clock.frames(10);
    let done = false;
    const second = r
      .playBatch(makePlan("slop"), {
        onBackwardDone: () => seen.push("second"),
      })
      .then(() => {
        done = true;
      });
    await clock.until(() => done, 4000);
    await Promise.all([first, second]);
    expect(seen).toEqual(["second"]);
  });

  it("rejects network state that does not match its topology", async () => {
    const { r } = await setup();
    const bad = makeState({ edgeWeights: new Float32Array(3) });
    expect(() => r.setNetwork(bad)).toThrow(RangeError);
    expect(() =>
      r.setNetwork(makeState({ topology: { layers: [3] } })),
    ).toThrow(RangeError);
  });

  it("accepts a different topology", async () => {
    const { r, clock } = await setup();
    r.setNetwork({
      topology: { layers: [2, 3, 1] },
      edgeWeights: new Float32Array(9).fill(0.5),
      neuronLevels: new Float32Array(6),
      neuronTint: new Array(6).fill(null),
      deadToday: [],
      inputs: [null, null],
      loss: 1,
      epoch: 1,
    });
    const plan: BatchPlan = {
      ...makePlan("fine"),
      path: [{ layer: 0, index: 0 }],
      activeEdges: [{ layer: 1, from: 0, to: 2 }],
      weightDeltas: [],
    };
    let done = false;
    const run = r.playBatch(plan).then(() => {
      done = true;
    });
    await clock.until(() => done, 4000);
    await run;
    expect(done).toBe(true);
  });

  it("rejects a plan that points outside the network", async () => {
    const { r } = await setup();
    const plan = makePlan("fine");
    plan.activeEdges = [{ layer: 1, from: 9, to: 99 }];
    await expect(r.playBatch(plan)).rejects.toThrow(RangeError);
  });

  it("finishes much faster with reduced motion", async () => {
    const normal = await setup();
    const reduced = await setup({ ...defaultOptions, reducedMotion: true });
    const count = async (s: typeof normal) => {
      let done = false;
      const run = s.r.playBatch(makePlan("emergent")).then(() => {
        done = true;
      });
      const n = await s.clock.until(() => done, 4000);
      await run;
      return n ?? 9999;
    };
    const a = await count(normal);
    const b = await count(reduced);
    expect(b).toBeLessThan(a / 2);
  });

  it("skips glows at low quality", async () => {
    const { r, clock, host } = await setup({
      ...defaultOptions,
      quality: "low",
    });
    await clock.frames(5);
    const canvas = host.children[0];
    const drawImages =
      canvas?.context.calls.filter((c) => c.name === "drawImage") ?? [];
    // Only the circuit board is blitted; no glow sprites.
    const frames = 5;
    expect(drawImages.length).toBeLessThanOrEqual(frames + 1);
    r.setQuality("high");
    canvas?.context.calls.splice(0);
    await clock.frames(5);
    expect(
      canvas?.context.calls.filter((c) => c.name === "drawImage").length,
    ).toBeGreaterThan(frames + 1);
  });

  it("reports frame stats", async () => {
    const { r, clock } = await setup();
    const stats: { fps: number; frameMs: number }[] = [];
    r.onFrameStats((s) => stats.push(s));
    await clock.frames(65);
    expect(stats.length).toBe(2);
    expect(stats[0]?.fps).toBeGreaterThan(0);
  });

  it("snapshot returns a PNG blob and rejects when export fails", async () => {
    const { r, host } = await setup();
    const blob = await r.snapshot();
    expect(blob.type).toBe("image/png");
    const canvas = host.children[0];
    if (canvas) canvas.failBlob = true;
    await expect(r.snapshot()).rejects.toThrow(/export/);
  });

  it("removes its canvas on dispose and refuses to play afterwards", async () => {
    const { r, host } = await setup();
    r.dispose();
    expect(host.children[0]?.removed).toBe(true);
    await expect(r.playBatch(makePlan("fine"))).rejects.toThrow(/not mounted/);
  });
});
