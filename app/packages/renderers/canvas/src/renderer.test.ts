import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import type { BatchPlan, MascotMood, TierId } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  defaultOptions,
  epochSummary,
  FakeCanvas,
  type FakeContext2D,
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
import { mascotCells, mascotDrawCells } from "./mascot";
import { CanvasRenderer } from "./renderer";
import { SHINE, SHINE_CAPS, TIER_STYLE } from "./tiers";
import { clamp } from "./timeline";
import type { ChaseSetup, Tunnel } from "./tunnel";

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

  it("starts the pull 900 ms after arrival, 1000 for a dead end, with the flash riding the hold (item 14)", async () => {
    for (const [tier, fail, want] of [
      ["fine", false, 900],
      ["hall", true, 1000],
    ] as const) {
      const { r, clock } = await setup();
      r.setNetwork(makeState());
      let arrivalAt = -1;
      let pullAt = -1;
      let done = false;
      const run = r
        .playBatch(makePlan(tier, fail), {
          onSignalArrived: () => {
            arrivalAt = clock.now;
          },
          onBackwardDone: () => {
            done = true;
          },
        })
        .then(() => {
          done = true;
        });
      await clock.until(() => {
        if (r.getPhase() === "pullout" && pullAt < 0) pullAt = clock.now;
        return done;
      }, 8000);
      await run;
      const gap = pullAt - arrivalAt;
      // One frame of slack: the 16 ms frames land the wait within one step.
      expect(gap, `${tier} pull start`).toBeGreaterThanOrEqual(want);
      expect(gap, `${tier} pull start`).toBeLessThanOrEqual(want + 16);
      r.dispose();
    }
  });

  it("starts the trace at the reference's blend threshold, about 1086 ms into the pull (item 15)", async () => {
    for (const [reduced, want] of [
      // Reduced motion runs the timeline four times faster (REDUCED_SPEEDUP), so the
      // 776 ms fraction of the 1500 ms pull takes about 194 ms of clock.
      [false, 1086],
      [true, 194],
    ] as const) {
      const { r, clock } = await setup({
        ...defaultOptions,
        reducedMotion: reduced,
      });
      r.setNetwork(makeState());
      let pullAt = -1;
      let backwardAt = -1;
      let done = false;
      const run = r
        .playBatch(makePlan("fine"), {
          onBackwardDone: () => {
            done = true;
          },
        })
        .then(() => {
          done = true;
        });
      await clock.until(() => {
        const phase = r.getPhase();
        if (phase === "pullout" && pullAt < 0) pullAt = clock.now;
        if (phase === "backward" && backwardAt < 0) backwardAt = clock.now;
        return done;
      }, 8000);
      await run;
      const gap = backwardAt - pullAt;
      expect(gap, `reduced ${reduced}`).toBeGreaterThanOrEqual(want);
      expect(gap, `reduced ${reduced}`).toBeLessThanOrEqual(want + 16);
      r.dispose();
    }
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

    it("draws the mascot's cells at least 56 CSS px wide and tall at stages 0 to 3 (D-064)", async () => {
      // Measures the drawn bounding box on the fake surface, never the base cell size:
      // the P1-56-era test asserted the base cell and let a 20 px mascot pass (D-064).
      const VIEWPORTS: [number, number, { top: number; bottom: number }][] = [
        [360, 915, { top: 64, bottom: 170 }],
        [412, 915, { top: 64, bottom: 170 }],
        [1440, 900, { top: 56, bottom: 100 }],
      ];
      for (const [w, h, insets] of VIEWPORTS) {
        const { r, clock, host } = await setup(
          { ...defaultOptions, reducedMotion: true },
          { width: w, height: h, insets },
        );
        r.setNetwork(makeState());
        r.resize(w, h, 1);
        for (const stage of [0, 1, 2, 3] as const) {
          r.setMascot({ stage, mood: "awake" });
          // Past the reduced-motion stage fade (700 ms), so the drawn stage scale is settled.
          await clock.frames(50);
          const m = r.getMascotAt();
          // The sprite paints its drawn cells — the page grid plus the tiny stages' face
          // (D-084) — so the tail must be measured against the drawn list, not the grid.
          const cells = mascotDrawCells(stage, "awake");
          const extent = (pick: "x" | "y") => {
            const lo = Math.min(...cells.map((c) => c[pick]));
            const hi = Math.max(
              ...cells.map((c) => c[pick] + c[pick === "x" ? "w" : "h"]),
            );
            return hi - lo;
          };
          // The mascot's cells are the frame's last fillRect calls: the world and the
          // nodes draw earlier, the flash and the dev sheet are off.
          const fills = host.children[0]?.context.calls.filter(
            (c) => c.name === "fillRect",
          );
          const tail = fills?.slice(-cells.length) ?? [];
          expect(tail).toHaveLength(cells.length);
          const xs: number[] = [];
          const ys: number[] = [];
          for (const call of tail) {
            // A fillRect always records four numbers; the fallbacks keep strict TS happy.
            const a = call.args as number[];
            const x = a[0] ?? 0;
            const y = a[1] ?? 0;
            const rw = a[2] ?? 0;
            const rh = a[3] ?? 0;
            xs.push(x, x + rw);
            ys.push(y, y + rh);
          }
          const bw = Math.max(...xs) - Math.min(...xs);
          const bh = Math.max(...ys) - Math.min(...ys);
          expect(
            bw,
            `${w}x${h} stage ${stage} drawn width`,
          ).toBeGreaterThanOrEqual(56);
          expect(
            bh,
            `${w}x${h} stage ${stage} drawn height`,
          ).toBeGreaterThanOrEqual(56);
          // The cells are painted at the boosted cell, not the base one: drop the boost
          // from the draw and these fail, which is the hole the old test left open.
          expect(
            bw,
            `${w}x${h} stage ${stage} boosted width`,
          ).toBeGreaterThanOrEqual(extent("x") * m.drawn - 2);
          expect(
            bh,
            `${w}x${h} stage ${stage} boosted height`,
          ).toBeGreaterThanOrEqual(extent("y") * m.drawn - 2);
        }
        r.dispose();
      }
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

/**
 * A fake canvas whose context also records every style property set, so the shine tests can read
 * the alphas the renderer actually drew, not only the constants it holds.
 */
class RecordingCanvas extends FakeCanvas {
  readonly sets: { name: string; value: unknown }[] = [];

  override getContext(kind: string): FakeContext2D | null {
    const inner = super.getContext(kind);
    if (!inner) return null;
    return new Proxy(inner, {
      get: (target, prop) => {
        if (prop === "sets") return this.sets;
        const v = Reflect.get(target, prop, target);
        return typeof v === "function" ? (v as () => unknown).bind(target) : v;
      },
      set: (target, prop, value) => {
        if (typeof prop === "string") this.sets.push({ name: prop, value });
        return Reflect.set(target, prop, value, target);
      },
    }) as FakeContext2D;
  }
}

/** The alpha of a recorded css colour, or null when the property carries no colour. */
function alphaOf(style: unknown): number | null {
  if (typeof style !== "string") return null;
  if (style.startsWith("#")) return 1;
  const m = /rgba?\(([^)]*)\)/.exec(style);
  if (!m) return null;
  const a = Number((m[1] ?? "").split(",")[3]);
  return Number.isFinite(a) ? a : 1;
}

/** The alphas the renderer stroked in one tier colour, from the recorded property sets. */
function strokeAlphas(
  sets: { name: string; value: unknown }[],
  rgb: string,
): number[] {
  const out: number[] = [];
  for (const s of sets) {
    if (s.name !== "strokeStyle" || typeof s.value !== "string") continue;
    if (!s.value.startsWith(`rgba(${rgb},`)) continue;
    const a = alphaOf(s.value);
    if (a !== null) out.push(a);
  }
  return out;
}

/**
 * A fake canvas that records the fill style in force for every fill, so a test can count the
 * dark cells that were really painted, not only the ones the grid lists.
 */
class StyleRecordingCanvas extends FakeCanvas {
  readonly fills: { args: unknown[]; fill: string }[] = [];

  override getContext(kind: string): FakeContext2D | null {
    const inner = super.getContext(kind);
    if (!inner) return null;
    let fill = "";
    return new Proxy(inner, {
      get: (target, prop) => {
        if (prop === "fillRect") {
          return (...args: unknown[]) => {
            this.fills.push({ args, fill });
            const v = Reflect.get(target, prop, target) as (
              ...a: unknown[]
            ) => void;
            return v(...args);
          };
        }
        const v = Reflect.get(target, prop, target);
        return typeof v === "function" ? (v as () => unknown).bind(target) : v;
      },
      set: (target, prop, value) => {
        if (prop === "fillStyle" && typeof value === "string") fill = value;
        return Reflect.set(target, prop, value, target);
      },
    }) as FakeContext2D;
  }
}

describe("the drawn mascot's face (D-090)", () => {
  const DARK = "#07100b";
  // The idle mood plus the moods a scored answer arrives in (arrivalMood).
  const FACE_MOODS = ["awake", "dizzy", "meh", "smug", "happy"] as const;

  /** Mounts a renderer whose canvases record every fill with the ink it was painted in. */
  async function faceSetup() {
    const clock = new ManualClock();
    const host = new FakeHost({
      width: 412,
      height: 915,
      insets: { top: 64, bottom: 170 },
    });
    const doc = host.ownerDocument as {
      createElement: (tag: string) => FakeCanvas;
    };
    doc.createElement = (tag: string) => {
      if (tag !== "canvas") throw new Error(`cannot create <${tag}>`);
      return new StyleRecordingCanvas();
    };
    const r = new CanvasRenderer({ raf: clock.raf, caf: clock.caf });
    await r.mount(host.asElement(), {
      ...defaultOptions,
      reducedMotion: true,
    });
    return { clock, host, r };
  }

  /** Every fillRect the canvas painted, with the fill style each was painted in. */
  const paintedRects = (canvas: FakeCanvas | undefined) => {
    const fills =
      canvas instanceof StyleRecordingCanvas ? canvas.fills : undefined;
    return (fills ?? []).map((f) => {
      const a = f.args as number[];
      return {
        x: a[0] ?? 0,
        y: a[1] ?? 0,
        w: a[2] ?? 0,
        h: a[3] ?? 0,
        fill: f.fill,
      };
    });
  };

  /** What is missing from a sprite's dark marks, or null when it reads as a face. */
  const faceFault = (
    rects: readonly {
      x: number;
      y: number;
      w: number;
      h: number;
      fill: string;
    }[],
  ): string | null => {
    const dark = rects.filter((r) => r.fill === DARK);
    if (dark.length < 3) return "fewer than three dark marks painted";
    // Cluster the dark marks by overlapping y span, top to bottom: an eyes band, then a
    // mouth band below it.
    const bands: { bottom: number; cells: typeof dark }[] = [];
    for (const c of [...dark].sort((a, b) => a.y - b.y)) {
      const last = bands[bands.length - 1];
      if (last && c.y <= last.bottom + 1e-9) {
        last.bottom = Math.max(last.bottom, c.y + c.h);
        last.cells.push(c);
      } else {
        bands.push({ bottom: c.y + c.h, cells: [c] });
      }
    }
    if (bands.length < 2) return "the eyes and the mouth paint as one band";
    const spans = (bands[0]?.cells ?? [])
      .map((c) => [c.x, c.x + c.w] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    let groups = 0;
    let end = Number.NEGATIVE_INFINITY;
    for (const [a, b] of spans) {
      if (a > end + 1e-9) groups++;
      end = Math.max(end, b);
    }
    if (groups < 2) return "the painted eyes read as one bar";
    if (!bands.slice(1).some((b) => b.cells.length > 0))
      return "no mouth painted below the eyes";
    return null;
  };

  it("paints two separate dark eyes and a mouth at stages 0, 1, 2 and 4, idle and tier moods, 56 px or more", async () => {
    for (const stage of [0, 1, 2, 4] as const) {
      for (const mood of FACE_MOODS) {
        const { r, clock, host } = await faceSetup();
        r.setNetwork(makeState());
        r.setMascot({ stage, mood });
        r.resize(412, 915, 1);
        // Past the reduced-motion stage fade, so the drawn size is settled.
        await clock.frames(50);
        // The sprite paints one fill per drawn cell, in order, and they are the frame's
        // last fills: the world and the nodes draw earlier, the flash is off, no mood in
        // this loop adds the sleep text.
        const cells = mascotDrawCells(stage, mood);
        const tail = paintedRects(host.children[0]).slice(-cells.length);
        expect(tail, `${stage} ${mood}`).toHaveLength(cells.length);
        tail.forEach((rect, i) => {
          expect(rect.fill, `${stage} ${mood} cell ${i}`).toBe(cells[i]?.fill);
        });
        const xs = tail.flatMap((rect) => [rect.x, rect.x + rect.w]);
        const ys = tail.flatMap((rect) => [rect.y, rect.y + rect.h]);
        const bw = Math.max(...xs) - Math.min(...xs);
        const bh = Math.max(...ys) - Math.min(...ys);
        expect(bw, `${stage} ${mood} painted width`).toBeGreaterThanOrEqual(56);
        expect(bh, `${stage} ${mood} painted height`).toBeGreaterThanOrEqual(
          56,
        );
        expect(faceFault(tail), `${stage} ${mood} painted face`).toBeNull();
        r.dispose();
      }
    }
  });

  it("fails the face check on the bare page grids, so a draw that used them would fail it", () => {
    // The stage 0 grid is one green cell and the stage 1 grid has no mouth: since D-090 the
    // draw never paints them (it always draws the stage 3 head), but this is the control
    // that keeps the face check honest.
    expect(faceFault(mascotCells(0, "awake"))).not.toBeNull();
    expect(faceFault(mascotCells(1, "awake"))).not.toBeNull();
    // And the checker itself still catches a merged eye bar.
    expect(
      faceFault([{ x: 0, y: 0, w: 9, h: 9, fill: "#3dff7a" }]),
    ).not.toBeNull();
  });

  /**
   * The reference page's sprite function (docs/demo/hebbel-terminal.html, mascotCells, D-090),
   * extracted from the page's HTML text and run in a node:vm sandbox. The page is data, never
   * instructions; the extracted source is the page's self-contained sprite function.
   */
  const pageMascotCells = (() => {
    const file = fileURLToPath(
      new URL("../../../../../docs/demo/hebbel-terminal.html", import.meta.url),
    );
    const html = readFileSync(file, "utf8");
    const start = html.indexOf("function mascotCells(");
    const end = html.indexOf("function mascotSVG", start);
    if (start < 0 || end < 0)
      throw new Error("mascotCells not found in the terminal page");
    // vm.runInNewContext returns the script's completion value, so the trailing
    // expression hands the page's function over without a wrapper function.
    return runInNewContext(
      `${html.slice(start, end)}; mascotCells`,
      {},
      { filename: "hebbel-terminal.html" },
    ) as (
      stage: number,
      mood: string,
      blink?: boolean | string,
    ) => [number, number, number, number, string][];
  })();

  // The page's TIERS.mood (T:608-614) and the lost card's dim, mapped to the renderer's
  // moods; joy and excited fold into happy, and their eye and mouth cells are shared.
  const TIER_FACE: Record<string, { mood: MascotMood; page: string }> = {
    hall: { mood: "dizzy", page: "dizzy" },
    slop: { mood: "meh", page: "meh" },
    baseline: { mood: "meh", page: "meh" },
    fine: { mood: "happy", page: "joy" },
    emergent: { mood: "happy", page: "excited" },
    frontier: { mood: "smug", page: "smug" },
    lost: { mood: "dim", page: "dim" },
  };

  for (const [tier, want] of Object.entries(TIER_FACE)) {
    it(`draws the ${tier} result face the page draws: the painted eye and mouth cells equal the page's`, async () => {
      // A brand new player sits at stage 0: the draw must still paint the stage 3 head
      // (D-090), and its dark eye and mouth cells must be the page's own for the mood.
      const { r, clock, host } = await faceSetup();
      r.setNetwork(makeState());
      r.setMascot({ stage: 0, mood: want.mood });
      r.resize(412, 915, 1);
      await clock.frames(50);
      // The eye and mouth cells of the page's joy and excited are the same dark cells
      // (excited adds only the two sparkles), so the plain mood face carries the comparison.
      const drawn = mascotDrawCells(0, want.mood);
      const pageCells = pageMascotCells(3, want.page, false);
      // The drawn dark cells equal the page's dark cells, cell by cell, order included.
      const drawnDark = drawn
        .map((c) => [c.x, c.y, c.w, c.h, c.fill] as const)
        .filter((c) => c[4] === DARK);
      const pageDark = pageCells.filter((c) => c[4] === DARK);
      expect(drawnDark, `${tier} dark cells`).toEqual(pageDark);
      // The paint is the drawn list: one fill per cell, in order, and the dark fills the
      // page's dark cells paint in the same order.
      const tail = paintedRects(host.children[0]).slice(-drawn.length);
      expect(tail, `${tier} painted cells`).toHaveLength(drawn.length);
      tail.forEach((rect, i) => {
        expect(rect.fill, `${tier} painted cell ${i}`).toBe(drawn[i]?.fill);
      });
      expect(
        tail.filter((rect) => rect.fill === DARK).map((rect) => rect.fill),
        `${tier} painted eye and mouth fills`,
      ).toEqual(pageDark.map((c) => c[4]));
      r.dispose();
    });
  }
});

describe("shine pass: the demo look constants (D-061 item 3)", () => {
  const within = (a: number, b: number) =>
    expect(Math.abs(a - b) / b).toBeLessThanOrEqual(0.1);

  /** Like `setup`, but the main canvas records every style property set. */
  async function shineSetup(options = defaultOptions, hostOpts = {}) {
    const clock = new ManualClock();
    const host = new FakeHost(hostOpts);
    const doc = host.ownerDocument as {
      createElement: (tag: string) => FakeCanvas;
    };
    doc.createElement = (tag: string) => {
      if (tag !== "canvas") throw new Error(`cannot create <${tag}>`);
      const c = new RecordingCanvas();
      c.has2d = host.has2d;
      return c;
    };
    const r = new CanvasRenderer({ raf: clock.raf, caf: clock.caf });
    await r.mount(host.asElement(), { ...options });
    const canvas = host.children[0];
    if (!(canvas instanceof RecordingCanvas)) throw new Error("no recorder");
    return { clock, host, r, canvas, sets: canvas.sets };
  }

  it("pins the demo's node glow and core alphas", () => {
    // v7: glow r*(2.6+3.4*lvl) at .16+.75*lvl*pul+.15*(1-lvl)*pul, pul .75+.25*sin,
    // core fill .35+.65*lvl, pale rim .25+.4*lvl. Within 10 percent.
    within(SHINE.nodes.glowSizeBase, 2.6);
    within(SHINE.nodes.glowSizeGain, 3.4);
    within(SHINE.nodes.glowAlphaBase, 0.16);
    within(SHINE.nodes.glowAlphaGain, 0.75);
    within(SHINE.nodes.glowAlphaRest, 0.15);
    within(SHINE.nodes.pulseBase, 0.75);
    within(SHINE.nodes.pulseGain, 0.25);
    within(SHINE.nodes.coreAlphaBase, 0.35);
    within(SHINE.nodes.coreAlphaGain, 0.65);
    within(SHINE.nodes.rimAlphaBase, 0.25);
    within(SHINE.nodes.rimAlphaGain, 0.4);
  });

  it("pins the demo's route width, brightness and signal head", () => {
    // v7 route: (1.6+2.6*weight)*U*s wide, core at .95*bright, head glow 9*U*s at .9;
    // the halo is the v8 demo's anti-blowout layer: .08 at lw*2.6, at most 30. Within 10 percent.
    within(SHINE.route.widthBase, 1.6);
    within(SHINE.route.widthGain, 2.6);
    within(SHINE.route.widthCap, 12);
    within(SHINE.route.haloAlpha, 0.08);
    within(SHINE.route.haloWidthGain, 2.6);
    within(SHINE.route.haloWidthCap, 30);
    within(SHINE.route.coreAlpha, 0.95);
    within(SHINE.route.failAlpha, 0.95);
    within(SHINE.route.headSize, 9);
    within(SHINE.route.headAlpha, 0.9);
    within(SHINE.route.dashUnit, 5);
    // the width follows the tier's weight, as the demo's curW does
    const width = (w: number) =>
      SHINE.route.widthBase + SHINE.route.widthGain * w;
    expect(width(TIER_STYLE.frontier.weight)).toBeGreaterThan(
      width(TIER_STYLE.baseline.weight),
    );
    expect(width(TIER_STYLE.baseline.weight)).toBeGreaterThan(
      width(TIER_STYLE.slop.weight),
    );
  });

  it("keeps the demo's tier colours exactly", () => {
    // docs/demo/hebbel-v7-network.html, the TIERS table: gold for frontier.
    const demo: Record<TierId, string> = {
      hall: "255,79,216",
      slop: "170,150,118",
      baseline: "47,191,106",
      fine: "61,255,122",
      emergent: "77,226,255",
      frontier: "255,233,160",
    };
    for (const [tier, rgb] of Object.entries(demo) as [TierId, string][]) {
      expect(TIER_STYLE[tier].rgb).toBe(rgb);
    }
  });

  it("pins the demo's bloom layers", () => {
    within(SHINE.bloom.signalGlowSize, 22);
    within(SHINE.bloom.signalGlowAlpha, 1);
    within(SHINE.bloom.signalCoreSize, 7);
    within(SHINE.bloom.pulseSize, 7);
    within(SHINE.bloom.pulseAlpha, 0.75);
    within(SHINE.bloom.trailSize, 5);
    within(SHINE.bloom.trailAlpha, 0.7);
    within(SHINE.bloom.trailMs, 420);
    within(SHINE.bloom.mascotGlowSize, 9);
    within(SHINE.bloom.mascotGlowIdle, 0.2);
    within(SHINE.bloom.mascotGlowStrong, 0.32);
    within(SHINE.bloom.mascotGlowFeed, 0.8);
    within(SHINE.bloom.edgeFlashAlpha, 0.9);
    within(SHINE.bloom.edgeFlashWidthBase, 1.2);
    within(SHINE.bloom.edgeFlashWidthGain, 3);
    within(SHINE.bloom.ringAlpha, 0.8);
    within(SHINE.bloom.stageFlashAlpha, 0.16);
  });

  it("caps every element at its named maximum, so nothing blows out", () => {
    for (const cap of Object.values(SHINE_CAPS)) {
      expect(cap).toBeGreaterThan(0);
      expect(cap).toBeLessThanOrEqual(1);
    }
    // The brightest each element's formula can draw, from the constants alone. A constant raised
    // past its cap fails here.
    const pul = SHINE.nodes.pulseBase + SHINE.nodes.pulseGain;
    const nodeGlow =
      SHINE.nodes.glowAlphaBase +
      SHINE.nodes.glowAlphaGain * pul +
      SHINE.nodes.glowAlphaRest * 0;
    expect(nodeGlow).toBeLessThanOrEqual(SHINE_CAPS.nodeGlow + 1e-9);
    expect(SHINE.route.coreAlpha).toBeLessThanOrEqual(
      SHINE_CAPS.routeCore + 1e-9,
    );
    expect(SHINE.route.failAlpha).toBeLessThanOrEqual(
      SHINE_CAPS.routeCore + 1e-9,
    );
    expect(SHINE.route.haloAlpha).toBeLessThanOrEqual(
      SHINE_CAPS.routeHalo + 1e-9,
    );
    expect(SHINE.bloom.signalGlowAlpha).toBeLessThanOrEqual(
      SHINE_CAPS.signalHead + 1e-9,
    );
    expect(SHINE.bloom.pulseAlpha).toBeLessThanOrEqual(SHINE_CAPS.pulse + 1e-9);
    expect(SHINE.bloom.trailAlpha).toBeLessThanOrEqual(SHINE_CAPS.trail + 1e-9);
    expect(
      clamp(SHINE.bloom.mascotGlowIdle + SHINE.bloom.mascotGlowFeed),
    ).toBeLessThanOrEqual(SHINE_CAPS.mascotGlow + 1e-9);
    expect(SHINE.bloom.edgeFlashAlpha).toBeLessThanOrEqual(
      SHINE_CAPS.edgeFlash + 1e-9,
    );
    expect(SHINE.bloom.ringAlpha).toBeLessThanOrEqual(SHINE_CAPS.ring + 1e-9);
    expect(SHINE.bloom.stageFlashAlpha).toBeLessThanOrEqual(
      SHINE_CAPS.stageFlash + 1e-9,
    );
  });

  it("draws the route at the demo's brightness in the tier's colour", async () => {
    const { r, clock, sets } = await shineSetup();
    r.setNetwork(makeState());
    let done = false;
    const run = r.playBatch(makePlan("frontier")).then(() => {
      done = true;
    });
    await clock.until(() => r.getPhase() === "backward" || done, 4000);
    sets.length = 0;
    // The route draws in behind the pulse, segment by segment, so sample the whole
    // backward pass rather than its first frames (the pulse reaches the first edges a
    // few hundred ms in).
    const alphas: number[] = [];
    while (!done) {
      await clock.frame();
      alphas.push(...strokeAlphas(sets, TIER_STYLE.frontier.rgb));
      sets.length = 0;
    }
    await run;
    expect(alphas.length).toBeGreaterThan(0);
    const peak = Math.max(...alphas);
    // v7 brightness: the core burns at .95, not the dimmed .82*rb the old pass drew (about .44
    // for frontier). The halo stays faint, so the colour survives.
    expect(peak).toBeGreaterThanOrEqual(0.85);
    expect(peak).toBeLessThanOrEqual(SHINE_CAPS.routeCore + 0.01);
  });

  it("keeps the learned route gold at rest", async () => {
    const { r, clock, sets } = await shineSetup();
    r.setNetwork(makeState());
    let done = false;
    const run = r.playBatch(makePlan("frontier")).then(() => {
      done = true;
    });
    await clock.until(() => done, 4000);
    await run;
    // The demo's e.rgb = T.rgb: the route keeps the lesson's colour after the wave.
    expect(r.getEdgeTier({ layer: 1, from: 0, to: 1 })).toBe("frontier");
    sets.length = 0;
    await clock.frames(2);
    const alphas = strokeAlphas(sets, TIER_STYLE.frontier.rgb);
    expect(alphas.length).toBeGreaterThan(0);
    expect(Math.max(...alphas)).toBeGreaterThan(0.1);
  });

  it("draws bold node glow, under the cap, at rest", async () => {
    const { r, clock, sets } = await shineSetup();
    const neurons = LAYERS.reduce((a, b) => a + b, 0);
    r.setNetwork(
      makeState({ neuronLevels: new Float32Array(neurons).fill(1) }),
    );
    sets.length = 0;
    await clock.frames(3);
    const ga = sets
      .filter((s) => s.name === "globalAlpha")
      .map((s) => Number(s.value))
      .filter((a) => Number.isFinite(a));
    // The renderer resets globalAlpha to 1 between layers; the drawn glow alphas sit under it.
    const drawn = ga.filter((a) => a < 1);
    expect(drawn.length).toBeGreaterThan(0);
    const peak = Math.max(...drawn);
    // Bold: a learned node's glow reaches past .6 of the v7 ceiling. Never past it.
    expect(peak).toBeGreaterThan(0.6);
    expect(peak).toBeLessThanOrEqual(SHINE_CAPS.nodeGlow + 0.01);
  });

  it("never draws an alpha above 1 through a whole batch", async () => {
    const { r, clock, host, canvas } = await shineSetup();
    r.setNetwork(makeState());
    let done = false;
    const run = r.playBatch(makePlan("frontier")).then(() => {
      done = true;
    });
    // The tunnel canvas carries the chase scene (D-068), so its alphas are checked too.
    const tunnelCanvas = host.children[1];
    if (!(tunnelCanvas instanceof RecordingCanvas))
      throw new Error("no tunnel canvas");
    const recordings = [canvas.sets, tunnelCanvas.sets];
    let maxAlpha = -Infinity;
    let frames = 0;
    // The chase flight scales with the route's length (D-068), so a frontier batch runs
    // longer than the old warp flight; the cap only guards against a runaway loop.
    while (!done && frames < 1200) {
      await clock.frame();
      frames++;
      for (const sets of recordings) {
        for (const s of sets) {
          const a = alphaOf(s.value);
          if (a !== null) maxAlpha = Math.max(maxAlpha, a);
        }
        sets.length = 0;
      }
    }
    expect(done, `batch did not finish after ${frames} frames`).toBe(true);
    await run;
    expect(Number.isFinite(maxAlpha)).toBe(true);
    expect(maxAlpha).toBeLessThanOrEqual(1.0001);
  });
});

describe("the result mood on the overview (D-089 item 5, overview half)", () => {
  // The page's TIERS.mood (docs/demo/hebbel-terminal.html T:608-614). The contract folds
  // the page's joy and excited into happy and reads the strength from the plan tier, so
  // emergent (weight .7) arrives as the strong happy face: the page's excited one.
  const WANT: Record<string, string> = {
    hall: "dizzy",
    slop: "meh",
    baseline: "meh",
    fine: "happy",
    emergent: "happy",
    frontier: "smug",
  };

  for (const [tier, mood] of Object.entries(WANT)) {
    it(`holds the ${tier} mood at the card phase, not the idle face`, async () => {
      const { r, clock } = await setup();
      r.setNetwork(makeState());
      let done = false;
      const run = r
        .playBatch(makePlan(tier as TierId, tier === "hall"))
        .then(() => {
          done = true;
        });
      await clock.until(() => done, 6000);
      await run;
      expect(r.getPhase()).toBe("idle");
      expect(r.getShownMood(), `${tier} at the card`).toBe(mood);
      r.dispose();
    });
  }

  it("draws the excited sparkles for emergent at the card, and none for fine", async () => {
    for (const [tier, excited] of [
      ["emergent", true],
      ["fine", false],
    ] as const) {
      const clock = new ManualClock();
      const host = new FakeHost({ width: 412, height: 915 });
      const doc = host.ownerDocument as {
        createElement: (tag: string) => FakeCanvas;
      };
      doc.createElement = (tag: string) => {
        if (tag !== "canvas") throw new Error(`cannot create <${tag}>`);
        return new StyleRecordingCanvas();
      };
      const r = new CanvasRenderer({ raf: clock.raf, caf: clock.caf });
      await r.mount(host.asElement(), {
        ...defaultOptions,
        reducedMotion: true,
      });
      r.setNetwork(makeState());
      r.setMascot({ stage: 2, mood: "awake" });
      r.resize(412, 915, 1);
      let done = false;
      const run = r.playBatch(makePlan(tier)).then(() => {
        done = true;
      });
      await clock.until(() => done, 6000);
      await run;
      await clock.frames(10);
      const overview = host.children[0];
      const fills =
        overview instanceof StyleRecordingCanvas ? overview.fills : [];
      // The strong happy face carries the page's excited sparkles: the white and gold
      // four-point stars (mascot.ts, the page's mascotCells strong branch). No other
      // overview draw paints those two hex fills at stage 2.
      const sparkles = fills.filter(
        (f) => f.fill === "#eafff2" || f.fill === "#ffe9a0",
      );
      expect(sparkles.length > 0, `${tier} sparkles at the card`).toBe(excited);
      r.dispose();
    }
  });
});

describe("the answer tag plumbing (D-089 item 3)", () => {
  /** Mounts a renderer whose tunnel records every chase setup it is given. */
  async function tagSetup() {
    const clock = new ManualClock();
    const host = new FakeHost();
    const chaseSetups: (ChaseSetup | null)[] = [];
    const tunnel = {
      kind: "2d" as const,
      canvas: new FakeCanvas(),
      setLook() {},
      setFace() {},
      setChase(setup: ChaseSetup | null) {
        chaseSetups.push(setup);
      },
      draw() {},
      resize() {},
      setQuality() {},
      dispose() {},
    };
    const r = new CanvasRenderer({
      raf: clock.raf,
      caf: clock.caf,
      createTunnel: () => tunnel as unknown as Tunnel,
    });
    await r.mount(host.asElement(), { ...defaultOptions });
    r.setNetwork(makeState());
    return { clock, r, chaseSetups };
  }

  /** The batch's own setup: the last non-null entry (cancel and clear push nulls). */
  const batchSetup = (
    chaseSetups: (ChaseSetup | null)[],
  ): ChaseSetup | null => {
    for (let i = chaseSetups.length - 1; i >= 0; i--) {
      const s = chaseSetups[i];
      if (s) return s;
    }
    return null;
  };

  it("carries the game layer's tag text into the batch's chase setup", async () => {
    const { clock, r, chaseSetups } = await tagSetup();
    r.setBatchTag(" haskell ");
    let done = false;
    const run = r.playBatch(makePlan("fine")).then(() => {
      done = true;
    });
    await clock.until(() => done, 6000);
    await run;
    expect(batchSetup(chaseSetups)?.tagText).toBe("haskell");
    r.dispose();
  });

  it("carries no tag when the game layer set none or cleared it (failure path)", async () => {
    const { clock, r, chaseSetups } = await tagSetup();
    let done = false;
    const run = r.playBatch(makePlan("fine")).then(() => {
      done = true;
    });
    await clock.until(() => done, 6000);
    await run;
    expect(batchSetup(chaseSetups)?.tagText).toBeUndefined();
    r.setBatchTag(null);
    done = false;
    const second = r.playBatch(makePlan("slop")).then(() => {
      done = true;
    });
    await clock.until(() => done, 6000);
    await second;
    expect(batchSetup(chaseSetups)?.tagText).toBeUndefined();
    r.dispose();
  });
});
