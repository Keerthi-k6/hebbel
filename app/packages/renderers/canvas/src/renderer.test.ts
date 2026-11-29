import type { BatchPlan } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  defaultOptions,
  epochSummary,
  FakeHost,
  LAYERS,
  ManualClock,
  MOODS,
  makePlan,
  makeState,
} from "../../conformance/src";
import {
  ALONG_RATIO,
  layerU,
  MIN_RADIUS_HIDDEN,
  MIN_RADIUS_INPUT,
  mascotBoost,
  mascotHalfExtent,
  mascotRestExtent,
  measure,
  STRETCH_LANDSCAPE,
  STRETCH_PORTRAIT,
} from "./layout";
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
    expect(order).toEqual([
      "enter",
      "route",
      "signal",
      "pullout",
      "backward",
      "idle",
    ]);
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

  it("rejects a second playBatch while one is running, and lets the first finish", async () => {
    const { r, clock } = await setup();
    const seen: string[] = [];
    const first = r.playBatch(makePlan("fine"), {
      onBackwardDone: () => seen.push("first"),
    });
    await clock.frames(10);
    await expect(
      r.playBatch(makePlan("slop"), {
        onBackwardDone: () => seen.push("second"),
      }),
    ).rejects.toThrow(Error);
    await expect(r.playEpochEnd(epochSummary)).rejects.toThrow(/already/);
    let done = false;
    const wait = first.then(() => {
      done = true;
    });
    await clock.until(() => done, 4000);
    await wait;
    expect(seen).toEqual(["first"]);
    // Once it is over, the next one is accepted.
    let again = false;
    const next = r.playBatch(makePlan("slop")).then(() => {
      again = true;
    });
    await clock.until(() => again, 4000);
    await next;
    expect(again).toBe(true);
  });

  it("lets setNetwork cancel a batch without its hooks, then accepts a new one", async () => {
    const { r, clock } = await setup();
    const seen: string[] = [];
    const first = r.playBatch(makePlan("fine"), {
      onBackwardDone: () => seen.push("first"),
    });
    await clock.frames(10);
    r.setNetwork(makeState());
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

  it("drops nebula, dust and glow sprites at low quality", async () => {
    const { r, clock, host } = await setup({
      ...defaultOptions,
      quality: "low",
    });
    r.setMascot({ stage: 4, mood: "awake" });
    await clock.frames(5);
    const canvas = host.children[0];
    const blits = () =>
      canvas?.context.calls.filter((c) => c.name === "drawImage").length ?? 0;
    expect(blits()).toBe(0);
    r.setQuality("high");
    canvas?.context.calls.splice(0);
    await clock.frames(5);
    expect(blits()).toBeGreaterThan(5 * 10);
    r.setQuality("low");
    canvas?.context.calls.splice(0);
    await clock.frames(5);
    expect(blits()).toBe(0);
  });

  it("reports frame stats about once a second", async () => {
    const { r, clock } = await setup();
    const stats: { fps: number; frameMs: number }[] = [];
    r.onFrameStats((s) => stats.push(s));
    await clock.frames(30);
    expect(stats.length).toBe(0);
    await clock.frames(35);
    expect(stats.length).toBe(1);
    expect(stats[0]?.fps).toBeCloseTo(62.5, 0);
    expect(stats[0]?.frameMs).toBeCloseTo(16, 0);
    await clock.frames(65);
    expect(stats.length).toBe(2);
  });

  it("reports slower frames honestly", async () => {
    const { r, clock } = await setup();
    const stats: { fps: number; frameMs: number }[] = [];
    r.onFrameStats((s) => stats.push(s));
    await clock.frames(40, 40);
    expect(stats.length).toBe(1);
    expect(stats[0]?.fps).toBeCloseTo(25, 0);
    expect(stats[0]?.frameMs).toBeCloseTo(40, 0);
  });

  it("snapshot returns a PNG blob and rejects when export fails", async () => {
    const { r, host } = await setup();
    const blob = await r.snapshot();
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBeGreaterThan(0);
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

  it("rejects speed 0, a negative speed, NaN and Infinity, and keeps the old speed", async () => {
    const { r, clock } = await setup();
    r.setSpeed(2);
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => r.setSpeed(bad)).toThrow(RangeError);
      expect(r.getSpeed()).toBe(2);
    }
    await clock.frames(2);
    r.setSpeed(1e12);
    expect(r.getSpeed()).toBe(1_000_000);
  });

  it("rejects a stage or mood it does not know", async () => {
    const { r } = await setup();
    expect(() =>
      r.setMascot({ stage: 5 as unknown as 4, mood: "awake" }),
    ).toThrow(RangeError);
    expect(() =>
      r.setMascot({ stage: 2, mood: "joy" as unknown as "awake" }),
    ).toThrow(RangeError);
    expect(() => r.setMascot({ stage: 1, mood: "dizzy" })).not.toThrow();
  });

  it("rejects a plan with a bad edge, a bad dead neuron or a bad delta", async () => {
    const { r } = await setup();
    const a = makePlan("hall", true);
    a.deadNeuron = { layer: 40, index: 0 };
    await expect(r.playBatch(a)).rejects.toThrow(RangeError);
    const b = makePlan("fine");
    b.weightDeltas = [{ edge: { layer: 1, from: 99, to: 0 }, from: 0, to: 1 }];
    await expect(r.playBatch(b)).rejects.toThrow(RangeError);
  });

  it("refuses to play before mount and after dispose, and never throws on a second dispose", async () => {
    const r = new CanvasRenderer({ raf: () => 1, caf: () => {} });
    await expect(r.playBatch(makePlan("fine"))).rejects.toThrow(/not mounted/);
    await expect(
      r.playEpochEnd({
        epoch: 1,
        lossStart: 1,
        lossEnd: 1,
        points: 1,
        stageBefore: 1,
        stageAfter: 1,
      }),
    ).rejects.toThrow(/not mounted/);
    await expect(r.snapshot()).rejects.toThrow(/not mounted/);
    expect(() => {
      r.dispose();
      r.dispose();
    }).not.toThrow();
    const clock = new ManualClock();
    await expect(
      r.mount(new FakeHost().asElement(), { ...defaultOptions }),
    ).rejects.toThrow(/disposed/);
    expect(clock.pending).toBe(0);
  });

  it("mounts with no WebGL: the main canvas asks only for 2D and the tunnel has its own canvas", async () => {
    const { host, clock, r } = await setup();
    await clock.frames(3);
    const asked = host.created.flatMap((c) => c.contextRequests);
    expect(asked.length).toBeGreaterThan(0);
    // The main canvas asks for 2D only. The tunnel has its own canvas and asks for WebGL first.
    const [main, tunnel, ...sprites] = host.created;
    expect(main?.contextRequests.every((k) => k === "2d")).toBe(true);
    expect(tunnel?.contextRequests[0]).toBe("webgl");
    for (const c of sprites)
      expect(c.contextRequests.every((k) => k === "2d")).toBe(true);
    expect(host.children).toEqual([main, tunnel]);
    expect(tunnel?.style.cssText).toMatch(/width:100%;height:100%/);
    r.dispose();
  });

  describe("fills the host and keeps clear of the interface", () => {
    const SIZES: [number, number][] = [
      [360, 640],
      [390, 844],
      [412, 915],
      [430, 932],
    ];

    it("draws the mascot big at 412 by 915 and keeps all of it, hop included, in the free area at every stage", async () => {
      const w = 412;
      const h = 915;
      const { r } = await setup(defaultOptions, {
        width: w,
        height: h,
        insets: { top: 64, bottom: 170 },
      });
      r.setNetwork(makeState());
      for (const stage of [0, 1, 2, 3, 4] as const) {
        r.setMascot({ stage, mood: "awake" });
        r.resize(w, h, 3);
        const m = r.getMascotAt();
        expect(m.cell).toBeLessThanOrEqual(9);
        expect(m.drawn).toBeGreaterThanOrEqual(1.5 * m.cell * 0.82);
        // Body is 4.5 cells each way; the hop goes up 1.7 cells and the landing squash 0.5 below.
        expect(m.y + 5 * m.drawn).toBeLessThanOrEqual(h - 170 + 0.5);
        expect(m.y - 6.2 * m.drawn).toBeGreaterThanOrEqual(64);
        expect(m.x - 4.5 * m.drawn).toBeGreaterThanOrEqual(0);
        expect(m.x + 4.5 * m.drawn).toBeLessThanOrEqual(w);
      }
      r.dispose();
    });

    it("keeps every neuron and the mascot inside the free area at the phone sizes", async () => {
      for (const [w, h] of SIZES) {
        const { r } = await setup(defaultOptions, {
          width: w,
          height: h,
          insets: { top: 64, bottom: 170 },
        });
        r.setNetwork(makeState());
        r.setMascot({ stage: 4, mood: "awake" });
        r.resize(w, h, 3);
        const info = r.getLayoutInfo();
        expect(info.insets).toEqual({ top: 64, bottom: 170 });
        let minY = 1e9;
        let maxY = -1e9;
        let minX = 1e9;
        let maxX = -1e9;
        for (let l = 0; l < LAYERS.length; l++) {
          for (let i = 0; i < (LAYERS[l] ?? 0); i++) {
            const p = r.getNeuronAt({ layer: l, index: i });
            if (!p) throw new Error("missing neuron");
            minY = Math.min(minY, p.y);
            maxY = Math.max(maxY, p.y);
            minX = Math.min(minX, p.x);
            maxX = Math.max(maxX, p.x);
          }
        }
        const m = r.getMascotAt();
        expect(minY).toBeGreaterThanOrEqual(64);
        expect(m.y + 4.5 * m.cell).toBeLessThanOrEqual(h - 170);
        expect(minX).toBeGreaterThan(0);
        expect(maxX).toBeLessThan(w);
        expect(m.y).toBeGreaterThan(maxY);
        // It uses the free height, and the nodes are big enough to read. The mascot cell has its
        // own floor (3.5): the cap for the links may lower it below the old 5.
        expect((m.y - minY) / (h - 64 - 170)).toBeGreaterThan(0.65);
        expect(m.cell).toBeGreaterThanOrEqual(3.5);
        r.dispose();
      }
    });

    it("grows left to right in landscape", async () => {
      const { r } = await setup(defaultOptions, {
        width: 1440,
        height: 900,
        insets: { top: 56, bottom: 100 },
      });
      r.resize(1440, 900, 1);
      const xs = LAYERS.map(
        (_, l) => r.getNeuronAt({ layer: l, index: 0 })?.x ?? 0,
      );
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      expect(r.getMascotAt().x).toBeGreaterThan(xs[xs.length - 1] ?? 0);
    });

    it("re-reads the insets when the interface moves its panels, without a resize", async () => {
      const { r, clock, host } = await setup(defaultOptions, {
        insets: { top: 40, bottom: 80 },
      });
      r.resize(390, 844, 2);
      const before = r.getMascotAt();
      host.setInsets(40, 300);
      await clock.frames(40);
      expect(r.getLayoutInfo().insets.bottom).toBe(300);
      expect(r.getMascotAt().y).toBeLessThan(before.y);
    });

    it("eases a change of insets over about 250 ms instead of jumping (P1-56)", async () => {
      const { r, clock, host } = await setup(defaultOptions, {
        width: 390,
        height: 844,
        insets: { top: 64, bottom: 170 },
      });
      r.resize(390, 844, 1);
      const before = r.getMascotAt().y;
      host.setInsets(64, 400);
      // The poll has not run yet, so nothing has moved: no jump.
      await clock.frames(1);
      expect(r.getMascotAt().y).toBeCloseTo(before, 6);
      // Partway through the ease.
      await clock.frames(9);
      const mid = r.getMascotAt().y;
      // Settled.
      await clock.frames(30);
      const after = r.getMascotAt().y;
      expect(after).toBeLessThan(mid);
      expect(mid).toBeLessThan(before);
      expect(mid).toBeGreaterThan(after);
      await clock.frames(10);
      expect(r.getMascotAt().y).toBeCloseTo(after, 6);
    });

    it("keeps the picture above a keyboard that covers the host, from --hb-vh", async () => {
      const { r, clock, host } = await setup(defaultOptions, {
        width: 390,
        height: 844,
        insets: { top: 64, bottom: 170 },
      });
      r.setNetwork(makeState());
      r.setMascot({ stage: 4, mood: "listen" });
      r.resize(390, 844, 2);
      const full = r.getMascotAt();
      host.style.setProperty("--hb-vh", "500px");
      await clock.frames(40);
      const m = r.getMascotAt();
      expect(r.getLayoutInfo().insets.bottom).toBe(170 + 344);
      expect(m.y + 4.5 * m.cell).toBeLessThanOrEqual(500 - 170);
      expect(m.y).toBeLessThan(full.y);
      // Garbage, zero, or a height larger than the host changes nothing.
      for (const bad of ["", "0px", "abc", "-5px", "2000px"]) {
        host.style.setProperty("--hb-vh", bad);
        await clock.frames(40);
        expect(r.getLayoutInfo().insets).toEqual({ top: 64, bottom: 170 });
      }
    });

    it("treats garbage and huge insets as safe values", async () => {
      const { r } = await setup(defaultOptions, {
        insets: { top: "auto", bottom: "-50px" },
      });
      r.resize(390, 844, 1);
      expect(r.getLayoutInfo().insets).toEqual({ top: 0, bottom: 0 });
      const big = await setup(defaultOptions, {
        insets: { top: 9000, bottom: 9000 },
      });
      big.r.resize(390, 844, 1);
      const i = big.r.getLayoutInfo().insets;
      expect(844 - i.top - i.bottom).toBeGreaterThanOrEqual(337);
      expect(big.r.getMascotAt().y).toBeGreaterThan(0);
    });

    it("works with a host that has no computed style at all", async () => {
      const host = new FakeHost();
      (host as { ownerDocument: unknown }).ownerDocument = {
        createElement: host.ownerDocument.createElement,
      };
      const clock = new ManualClock();
      const r = new CanvasRenderer({ raf: clock.raf, caf: clock.caf });
      await r.mount(host.asElement(), { ...defaultOptions });
      await clock.frames(2);
      expect(r.getLayoutInfo().insets).toEqual({ top: 0, bottom: 0 });
    });
  });

  describe("layout geometry at ten window sizes (P1-56)", () => {
    const SIZES: [number, number][] = [
      [360, 640],
      [390, 844],
      [412, 915],
      [450, 980],
      [1024, 768],
      [1280, 720],
      [1440, 900],
      [1920, 1080],
      [1920, 600],
      [2576, 801],
    ];
    // Realistic dock heights: the prompt phase and the intro (estimates from the task).
    const DOCKS = [230, 100];
    const TOP = 64;
    // u spacing between neighbouring layers of the five-layer network.
    const GAP_U = layerU(5, 1) - layerU(5, 0);

    async function measureAt(w: number, h: number, dock: number) {
      const { r } = await setup(defaultOptions, {
        width: w,
        height: h,
        insets: { top: TOP, bottom: dock },
      });
      r.setNetwork(makeState());
      r.setMascot({ stage: 2, mood: "awake" });
      r.resize(w, h, 1);
      const info = r.getLayoutInfo();
      const free = {
        x0: 4,
        x1: w - 4,
        y0: TOP,
        y1: h - info.insets.bottom,
      };
      let x0 = 1e9;
      let x1 = -1e9;
      let y0 = 1e9;
      let y1 = -1e9;
      let minHidden = 1e9;
      let minInput = 1e9;
      for (let l = 0; l < LAYERS.length; l++) {
        for (let i = 0; i < (LAYERS[l] ?? 0); i++) {
          const p = r.getNeuronAt({ layer: l, index: i });
          if (!p) throw new Error("missing neuron");
          x0 = Math.min(x0, p.x);
          x1 = Math.max(x1, p.x);
          y0 = Math.min(y0, p.y);
          y1 = Math.max(y1, p.y);
          if (l === 0) minInput = Math.min(minInput, p.r);
          else minHidden = Math.min(minHidden, p.r);
        }
      }
      const m = r.getMascotAt();
      x0 = Math.min(x0, m.x);
      x1 = Math.max(x1, m.x);
      y0 = Math.min(y0, m.y);
      y1 = Math.max(y1, m.y);
      return {
        r,
        info,
        free,
        box: { x0, x1, y0, y1 },
        m,
        minHidden,
        minInput,
      };
    }

    for (const dock of DOCKS) {
      it(`keeps the picture inside the free area, centred, at a ${dock} px dock`, async () => {
        for (const [w, h] of SIZES) {
          const t = await measureAt(w, h, dock);
          const fw = t.free.x1 - t.free.x0;
          const fh = t.free.y1 - t.free.y0;
          expect(t.box.x0, `${w}x${h} left`).toBeGreaterThanOrEqual(
            t.free.x0 - 0.5,
          );
          expect(t.box.x1, `${w}x${h} right`).toBeLessThanOrEqual(
            t.free.x1 + 0.5,
          );
          expect(t.box.y0, `${w}x${h} top`).toBeGreaterThanOrEqual(
            t.free.y0 - 0.5,
          );
          expect(t.box.y1, `${w}x${h} bottom`).toBeLessThanOrEqual(
            t.free.y1 + 0.5,
          );
          expect(
            Math.abs((t.box.x0 + t.box.x1) / 2 - (t.free.x0 + t.free.x1) / 2),
            `${w}x${h} centred x`,
          ).toBeLessThanOrEqual(0.03 * fw);
          expect(
            Math.abs((t.box.y0 + t.box.y1) / 2 - (t.free.y0 + t.free.y1) / 2),
            `${w}x${h} centred y`,
          ).toBeLessThanOrEqual(0.03 * fh);
          const hCov = (t.box.y1 - t.box.y0) / fh;
          const wCov = (t.box.x1 - t.box.x0) / fw;
          // The height is used, or the width is the limit and is used.
          expect(hCov >= 0.7 || wCov >= 0.9, `${w}x${h} coverage`).toBe(true);
          if (w >= 1440)
            expect(hCov, `${w}x${h} height`).toBeGreaterThanOrEqual(0.7);
          t.r.dispose();
        }
      });

      it(`keeps the design gap and the mascot attached at a ${dock} px dock`, async () => {
        for (const [w, h] of SIZES) {
          const t = await measureAt(w, h, dock);
          const limit = t.info.portrait ? STRETCH_PORTRAIT : STRETCH_LANDSCAPE;
          // The layer gap never passes the stretch limit times the design gap.
          expect(t.info.frame.along, `${w}x${h} gap`).toBeLessThanOrEqual(
            t.info.frame.across * ALONG_RATIO * limit + 1e-6,
          );
          expect(t.info.frame.stretch, `${w}x${h} stretch`).toBeLessThanOrEqual(
            limit + 1e-9,
          );
          // The mascot sits within 1.15 gaps of the nearest output neuron.
          const gap = t.info.frame.along * GAP_U;
          let near = 1e9;
          const out = LAYERS[LAYERS.length - 1] ?? 0;
          for (let i = 0; i < out; i++) {
            const p = t.r.getNeuronAt({ layer: LAYERS.length - 1, index: i });
            if (!p) throw new Error("missing output neuron");
            near = Math.min(near, Math.hypot(p.x - t.m.x, p.y - t.m.y));
          }
          expect(near, `${w}x${h} mascot`).toBeLessThanOrEqual(1.15 * gap);
          t.r.dispose();
        }
      });

      it(`keeps nodes and the mascot readable at a ${dock} px dock`, async () => {
        for (const [w, h] of SIZES) {
          const t = await measureAt(w, h, dock);
          expect(t.minHidden, `${w}x${h} hidden node`).toBeGreaterThanOrEqual(
            MIN_RADIUS_HIDDEN,
          );
          expect(t.minInput, `${w}x${h} input node`).toBeGreaterThanOrEqual(
            MIN_RADIUS_INPUT,
          );
          expect(t.m.cell, `${w}x${h} mascot cell`).toBeGreaterThanOrEqual(3.5);
          t.r.dispose();
        }
      });
    }

    it("stays inside the free area with the keyboard open", async () => {
      // Visual viewport 412 by about 520; the dock holds only the input row (estimate).
      const t = await measureAt(412, 520, 70);
      const fw = t.free.x1 - t.free.x0;
      const fh = t.free.y1 - t.free.y0;
      expect(t.box.x0).toBeGreaterThanOrEqual(t.free.x0 - 0.5);
      expect(t.box.x1).toBeLessThanOrEqual(t.free.x1 + 0.5);
      expect(t.box.y0).toBeGreaterThanOrEqual(t.free.y0 - 0.5);
      expect(t.box.y1).toBeLessThanOrEqual(t.free.y1 + 0.5);
      expect((t.box.y1 - t.box.y0) / 520).toBeGreaterThanOrEqual(0.4);
      expect(fw).toBeGreaterThan(0);
      expect(fh).toBeGreaterThan(0);
      t.r.dispose();
    });

    it("getGeometry reports the numbers the checks use", async () => {
      const { r } = await setup(defaultOptions, {
        width: 412,
        height: 915,
        insets: { top: 64, bottom: 230 },
      });
      r.setNetwork(makeState());
      r.setMascot({ stage: 2, mood: "awake" });
      r.resize(412, 915, 1);
      const g = r.getGeometry();
      expect(g.width).toBe(412);
      expect(g.height).toBe(915);
      expect(g.insets).toEqual({ top: 64, bottom: 230 });
      expect(g.free.y0).toBe(64);
      expect(g.free.y1).toBe(915 - 230);
      expect(g.box.x0).toBeLessThan(g.box.x1);
      expect(g.box.y0).toBeLessThan(g.box.y1);
      expect(g.minNodeRadius).toBeGreaterThanOrEqual(MIN_RADIUS_HIDDEN);
      expect(g.mascot.cell).toBeGreaterThanOrEqual(3.5);
      expect(g.stretch).toBeGreaterThanOrEqual(1);
      // The reported box matches the test aids.
      const m = r.getMascotAt();
      expect(g.mascot.x).toBeCloseTo(m.x, 6);
      expect(g.mascot.y).toBeCloseTo(m.y, 6);
      r.dispose();
    });
  });

  describe("fills the free area on the limiting side (P1-70)", () => {
    const SIZES: [number, number][] = [
      [360, 640],
      [390, 844],
      [412, 915],
      [450, 980],
      [1024, 768],
      [1280, 720],
      [1440, 900],
      [1920, 1080],
      [1920, 600],
      [2576, 801],
    ];
    const DOCKS = [230, 100];
    const TOP = 64;
    const GAP_U = layerU(5, 1) - layerU(5, 0);

    for (const dock of DOCKS) {
      it(`fills the limiting side with the drawn box at a ${dock} px dock`, async () => {
        for (const [w, h] of SIZES) {
          const { r } = await setup(defaultOptions, {
            width: w,
            height: h,
            insets: { top: TOP, bottom: dock },
          });
          r.setNetwork(makeState());
          r.setMascot({ stage: 2, mood: "awake" });
          r.resize(w, h, 1);
          const g = r.getGeometry();
          const info = r.getLayoutInfo();
          const fw = g.free.x1 - g.free.x0;
          const fh = g.free.y1 - g.free.y0;
          const wCov = (g.box.x1 - g.box.x0) / fw;
          const hCov = (g.box.y1 - g.box.y0) / fh;
          const fill = `h=${(hCov * 100).toFixed(1)}% w=${(wCov * 100).toFixed(1)}%`;
          // Inside the free area, centred in it.
          expect(g.box.x0, `${w}x${h} left`).toBeGreaterThanOrEqual(
            g.free.x0 - 0.5,
          );
          expect(g.box.x1, `${w}x${h} right`).toBeLessThanOrEqual(
            g.free.x1 + 0.5,
          );
          expect(g.box.y0, `${w}x${h} top`).toBeGreaterThanOrEqual(
            g.free.y0 - 0.5,
          );
          expect(g.box.y1, `${w}x${h} bottom`).toBeLessThanOrEqual(
            g.free.y1 + 0.5,
          );
          expect(
            Math.abs(g.box.x0 + g.box.x1 - g.free.x0 - g.free.x1) / 2 / fw,
            `${w}x${h} centred x`,
          ).toBeLessThanOrEqual(0.03);
          expect(
            Math.abs(g.box.y0 + g.box.y1 - g.free.y0 - g.free.y1) / 2 / fh,
            `${w}x${h} centred y`,
          ).toBeLessThanOrEqual(0.03);
          // The limiting side is the axis whose reserved box comes nearest to the free area's
          // edge (the fit scales until that edge is touched); the drawn network must cover at
          // least 90 percent of it.
          const unit = Math.min(2.2, Math.max(1, info.frame.across / 110));
          const boost = mascotBoost(info.portrait);
          const union = measure(info.frame, {
            width: w,
            height: h,
            insets: g.insets,
            portrait: info.portrait,
            mascotHalf: mascotHalfExtent(g.mascot.cell, boost),
            mascotRest: mascotRestExtent(g.mascot.cell, boost),
            nodeMargin: 6 * unit + 1.5,
          });
          const minX = Math.min(union.x0 - g.free.x0, g.free.x1 - union.x1);
          const minY = Math.min(union.y0 - g.free.y0, g.free.y1 - union.y1);
          const heightLimits = minY <= minX;
          expect(
            (heightLimits ? hCov : wCov) >= 0.9,
            `${w}x${h} fill (${fill})`,
          ).toBe(true);
          // The stretch caps bind the along-axis spacing, never the uniform scale.
          const limit = info.portrait ? STRETCH_PORTRAIT : STRETCH_LANDSCAPE;
          expect(info.frame.stretch, `${w}x${h} stretch`).toBeLessThanOrEqual(
            limit + 1e-9,
          );
          expect(info.frame.along, `${w}x${h} gap`).toBeLessThanOrEqual(
            info.frame.across * ALONG_RATIO * limit + 1e-6,
          );
          // The mascot stays attached and the nodes stay readable.
          const gap = info.frame.along * GAP_U;
          let near = 1e9;
          const out = LAYERS[LAYERS.length - 1] ?? 0;
          for (let i = 0; i < out; i++) {
            const p = r.getNeuronAt({ layer: LAYERS.length - 1, index: i });
            if (!p) throw new Error("missing output neuron");
            near = Math.min(
              near,
              Math.hypot(p.x - g.mascot.x, p.y - g.mascot.y),
            );
          }
          expect(near, `${w}x${h} mascot`).toBeLessThanOrEqual(1.15 * gap);
          expect(
            g.minNodeRadius,
            `${w}x${h} hidden node`,
          ).toBeGreaterThanOrEqual(MIN_RADIUS_HIDDEN);
          expect(g.mascot.cell, `${w}x${h} mascot cell`).toBeGreaterThanOrEqual(
            3.5,
          );
          r.dispose();
        }
      });
    }

    it("still fills at least 40 percent of the height with the keyboard open", async () => {
      const { r } = await setup(defaultOptions, {
        width: 412,
        height: 520,
        insets: { top: 56, bottom: 70 },
      });
      r.setNetwork(makeState());
      r.setMascot({ stage: 2, mood: "awake" });
      r.resize(412, 520, 1);
      const g = r.getGeometry();
      expect(g.box.y0).toBeGreaterThanOrEqual(g.free.y0 - 0.5);
      expect(g.box.y1).toBeLessThanOrEqual(g.free.y1 + 0.5);
      expect((g.box.y1 - g.box.y0) / 520).toBeGreaterThanOrEqual(0.4);
      r.dispose();
    });
  });

  describe("world stage", () => {
    it("shows the first stage at once and cross-fades a rise", async () => {
      const { r, clock } = await setup();
      r.setMascot({ stage: 1, mood: "awake" });
      await clock.frames(2);
      expect(r.getWorldStage()).toBe(1);
      r.setMascot({ stage: 3, mood: "awake" });
      const seen: number[] = [];
      for (let i = 0; i < 200; i++) {
        await clock.frame();
        seen.push(r.getWorldStage());
      }
      expect(seen[2]).toBeGreaterThan(1);
      expect(seen[2]).toBeLessThan(3);
      expect(seen.some((v) => v > 1.3 && v < 2.7)).toBe(true);
      for (let i = 1; i < seen.length; i++)
        expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1] ?? 0);
      expect(seen[seen.length - 1]).toBe(3);
    });

    it("fades faster with reduced motion", async () => {
      const slow = await setup();
      const fast = await setup({ ...defaultOptions, reducedMotion: true });
      for (const s of [slow, fast]) {
        s.r.setMascot({ stage: 0, mood: "awake" });
        await s.clock.frames(2);
        s.r.setMascot({ stage: 4, mood: "awake" });
        await s.clock.frames(60);
      }
      expect(fast.r.getWorldStage()).toBe(4);
      expect(slow.r.getWorldStage()).toBeLessThan(3);
    });

    it("flashes briefly when the stage rises, not on the first stage and not with reduced motion", async () => {
      const flashes = async (reduced: boolean, rise: boolean) => {
        const { r, clock, host } = await setup({
          ...defaultOptions,
          reducedMotion: reduced,
        });
        r.setMascot({ stage: 1, mood: "awake" });
        await clock.frames(2);
        const canvas = host.children[0];
        const flashStyle = () =>
          String(
            ((canvas?.context ?? {}) as Record<string, unknown>).fillStyle,
          );
        if (rise) r.setMascot({ stage: 2, mood: "awake" });
        canvas?.context.calls.splice(0);
        let styleSeen = false;
        for (let i = 0; i < 6; i++) {
          await clock.frame();
          if (flashStyle().startsWith("rgba(77,226,255")) styleSeen = true;
        }
        return styleSeen;
      };
      expect(await flashes(false, true)).toBe(true);
      expect(await flashes(false, false)).toBe(false);
      expect(await flashes(true, true)).toBe(false);
    });

    it("draws more at the frontier than at the first stage", async () => {
      const count = async (stage: 0 | 4) => {
        const { r, clock, host } = await setup();
        r.setMascot({ stage, mood: "awake" });
        await clock.frames(2);
        const canvas = host.children[0];
        canvas?.context.calls.splice(0);
        await clock.frames(1);
        return canvas?.context.calls.length ?? 0;
      };
      expect(await count(4)).toBeGreaterThan(await count(0));
    });
  });

  describe("mascot links", () => {
    it("joins every output neuron to the mascot and draws the lines at rest", async () => {
      const { r, clock, host } = await setup();
      r.setNetwork(makeState());
      r.setMascot({ stage: 2, mood: "awake" });
      await clock.frames(80);
      const outCount = LAYERS[LAYERS.length - 1] ?? 0;
      expect(r.getLinks()).toHaveLength(outCount);
      const m = r.getMascotAt();
      const canvas = host.children[0];
      canvas?.context.calls.splice(0);
      await clock.frames(1);
      const calls = canvas?.context.calls ?? [];
      let drawn = 0;
      calls.forEach((c, i) => {
        const nx = calls[i + 1];
        if (
          c.name === "moveTo" &&
          nx?.name === "lineTo" &&
          Math.abs(Number(nx.args[0]) - m.x) < 25 &&
          Math.abs(Number(nx.args[1]) - m.y) < 25
        )
          drawn++;
      });
      // The camera sways a little at rest, so match near the mascot, not on its exact spot.
      expect(drawn).toBe(outCount);
    });

    it("takes the weight from the neuron's learned level and adds no edge", async () => {
      const { r } = await setup();
      const state = makeState();
      r.setNetwork(state);
      const last = LAYERS.length - 1;
      const level = (state.neuronLevels ?? []).length;
      expect(level).toBeGreaterThan(0);
      for (const l of r.getLinks()) {
        expect(l.level).toBeGreaterThanOrEqual(0);
        expect(l.level).toBeLessThanOrEqual(1);
      }
      expect(
        r.getEdgeWeight({ layer: last, from: 0, to: 0 }),
      ).toBeGreaterThanOrEqual(0);
      expect(r.getEdgeWeight({ layer: last + 1, from: 0, to: 0 })).toBe(
        undefined,
      );
    });
  });

  describe("mascot", () => {
    it("draws every mood at every stage, and each mood paints something different", async () => {
      const keys = new Set<string>();
      for (const mood of MOODS) {
        const { r, clock, host } = await setup({
          ...defaultOptions,
          reducedMotion: true,
        });
        r.setMascot({ stage: 4, mood });
        await clock.frames(2);
        const canvas = host.children[0];
        canvas?.context.calls.splice(0);
        await clock.frames(1);
        const fills = (canvas?.context.calls ?? [])
          .filter((c) => c.name === "fillRect" && c.args[2] !== 1)
          .map((c) => c.args.join(","))
          .join(";");
        keys.add(fills);
      }
      expect(keys.size).toBe(MOODS.length);
    });

    it("never changes the mood by itself, even after a batch", async () => {
      const { r, clock } = await setup();
      r.setMascot({ stage: 3, mood: "listen" });
      let done = false;
      const run = r.playBatch(makePlan("frontier")).then(() => {
        done = true;
      });
      await clock.until(() => done, 4000);
      await run;
      expect(r.getMascot()).toEqual({ stage: 3, mood: "listen" });
      r.setMascot({ stage: 3, mood: "happy" });
      expect(r.getMascot().mood).toBe("happy");
    });

    it("draws the dev expression sheet with all ten moods, and clears it", async () => {
      const { r, clock } = await setup();
      r.devShowExpressions(true);
      await clock.frames(3);
      expect([...r.getSheetMoods()]).toEqual(MOODS);
      r.devShowExpressions(false);
      await clock.frames(1);
      expect(r.getSheetMoods()).toEqual([]);
    });

    it("lays the sheet out in two columns on a phone and ten on a desktop", async () => {
      for (const [w, h] of [
        [390, 844],
        [1440, 900],
      ] as const) {
        const { r, clock, host } = await setup(defaultOptions, {
          width: w,
          height: h,
        });
        r.devShowExpressions(true);
        await clock.frames(2);
        const texts = (host.children[0]?.context.calls ?? [])
          .filter(
            (c) => c.name === "fillText" && !String(c.args[0]).includes("tap"),
          )
          .map((c) => c.args[1] as number);
        const xs = new Set(texts.map((x) => Math.round(x)));
        expect(xs.size).toBe(w < 520 ? 2 : 10);
      }
    });

    it("shows every mood at every stage: all 50 on a desktop, one stage a page on a phone", async () => {
      const wide = await setup(defaultOptions, { width: 1440, height: 900 });
      wide.r.devShowExpressions(true);
      await wide.clock.frames(2);
      expect(wide.r.getSheetMoods()).toHaveLength(50);
      for (const stage of [0, 1, 2, 3, 4])
        expect(wide.r.getSheetStages().filter((s) => s === stage)).toHaveLength(
          10,
        );
      const phone = await setup(defaultOptions, { width: 412, height: 915 });
      phone.r.devShowExpressions(true);
      await phone.clock.frames(2);
      expect(new Set(phone.r.getSheetStages())).toEqual(new Set([0]));
      phone.r.devSheetPage(3);
      await phone.clock.frames(2);
      expect(new Set(phone.r.getSheetStages())).toEqual(new Set([3]));
      expect(phone.r.getSheetMoods()).toHaveLength(10);
      // A page number that is not whole is ignored, and pages wrap.
      phone.r.devSheetPage(Number.NaN);
      phone.r.devSheetPage(5);
      await phone.clock.frames(2);
      expect(new Set(phone.r.getSheetStages())).toEqual(new Set([0]));
    });

    it("holds the mascot still with reduced motion", async () => {
      const { r, clock, host } = await setup({
        ...defaultOptions,
        reducedMotion: true,
      });
      r.setMascot({ stage: 3, mood: "dizzy" });
      const seen = new Set<string>();
      for (let i = 0; i < 12; i++) {
        await clock.frame(100);
        const canvas = host.children[0];
        const t = (canvas?.context.calls ?? []).filter(
          (c) => c.name === "translate",
        );
        seen.add(JSON.stringify(t.slice(-3)));
        canvas?.context.calls.splice(0);
      }
      expect(seen.size).toBe(1);
    });
  });

  describe("finger drag", () => {
    it("sets touch-action pan-y so the page still scrolls", async () => {
      const { host } = await setup();
      expect(host.children[0]?.touchAction).toBe("pan-y");
    });

    it("turns the picture with a horizontal drag, clamps it, and eases back", async () => {
      const { r, clock, host } = await setup({
        ...defaultOptions,
        reducedMotion: true,
      });
      const canvas = host.children[0];
      if (!canvas) throw new Error("no canvas");
      await clock.frames(2);
      expect(r.getView().yaw).toBe(0);
      canvas.fire("pointerdown", { clientX: 100, clientY: 400 });
      expect(canvas.captured).toEqual([1]);
      for (let i = 1; i <= 10; i++)
        canvas.fire("pointermove", { clientX: 100 + i * 10, clientY: 400 });
      await clock.frame();
      const turned = r.getView().yaw;
      expect(turned).toBeGreaterThan(0.5);
      canvas.fire("pointermove", { clientX: 1e6, clientY: 400 });
      await clock.frame();
      expect(r.getView().yaw).toBeLessThanOrEqual(0.78);
      canvas.fire("pointerup", { clientX: 1e6, clientY: 400 });
      await clock.frames(200);
      expect(Math.abs(r.getView().yaw)).toBeLessThan(0.05);
    });

    it("ignores another pointer, a right click and a broken report", async () => {
      const { r, clock, host } = await setup({
        ...defaultOptions,
        reducedMotion: true,
      });
      const canvas = host.children[0];
      if (!canvas) throw new Error("no canvas");
      canvas.fire("pointerdown", { pointerType: "mouse", button: 2 });
      canvas.fire("pointermove", { clientX: 500 });
      await clock.frame();
      expect(r.getView().yaw).toBe(0);
      canvas.fire("pointerdown", { pointerId: 3, clientX: 10 });
      canvas.fire("pointermove", { pointerId: 9, clientX: 300 });
      canvas.fire("pointermove", { pointerId: 3, clientX: Number.NaN });
      await clock.frame();
      expect(r.getView().yaw).toBe(0);
      expect(Number.isFinite(r.getView().pitch)).toBe(true);
    });

    it("releases its listeners on dispose", async () => {
      const { r, host } = await setup();
      const canvas = host.children[0];
      expect(canvas?.listenerCount).toBeGreaterThan(0);
      r.dispose();
      expect(canvas?.listenerCount).toBe(0);
    });

    it("still works when the browser cannot capture the pointer", async () => {
      const { r, clock, host } = await setup({
        ...defaultOptions,
        reducedMotion: true,
      });
      const canvas = host.children[0];
      if (!canvas) throw new Error("no canvas");
      canvas.setPointerCapture = () => {
        throw new Error("gone");
      };
      canvas.fire("pointerdown", { clientX: 0 });
      canvas.fire("pointermove", { clientX: 40 });
      await clock.frame();
      expect(r.getView().yaw).toBeGreaterThan(0.2);
    });
  });
});
